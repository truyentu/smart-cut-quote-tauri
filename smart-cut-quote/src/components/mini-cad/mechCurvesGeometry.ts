/**
 * Mechanical Circle & Arc Construction Modes (Clean-Room TypeScript)
 *
 * Contract (`CAD-WORKFLOW-COMPLETION-B01`):
 * - #28 F-CURVES-MECH-MODES:
 *   - `CIRCLE` Center-Diameter (`C` -> `D`): `2e-7 < Ø <= 2e6 mm`, stores `r = Ø / 2`.
 *   - `CIRCLE` Tan-Tan-Radius (`C` -> `TTR`): exact offset locus intersection across
 *     `LINE`, `CIRCLE`, and `ARC`, choosing the candidate minimizing `||T1 - H1|| + ||T2 - H2||`.
 *   - `ARC` Center-Start-End (`CSE`): CCW default or CW (`clockwise = true`, swapping
 *     start/end angles so native CCW `ArcEntity` traces the requested CW sweep).
 *   - `ARC` Start-End-Radius (`SER`): `|R| >= chord / 2 - 1e-7`, `R > 0` minor CCW (`<= π`),
 *     `R < 0` major CCW (`> π`).
 *
 * Explicit geometric tolerances:
 * - MECH_CURVE_EPS = 1e-7 mm
 * - MECH_CURVE_COORD_LIMIT = 1e6 mm (±1,000,000 mm)
 * - MECH_CURVE_ANG_TOL = 1e-9 rad
 */

import type {
  ArcEntity,
  CircleEntity,
  LineEntity,
  Point2D,
} from '../../lib/dxf-editor/types';
import { ANG_TOL, GEOM_EPS, normalizeAngle } from './bulgeGeometry';
import { angleOnArc, arcPoint, arcSweep } from './curveGeometry';

export const MECH_CURVE_EPS = GEOM_EPS; // 1e-7 mm
export const MECH_CURVE_COORD_LIMIT = 1e6; // ±1,000,000 mm
export const MECH_CURVE_ANG_TOL = ANG_TOL; // 1e-9 rad

const EPS = MECH_CURVE_EPS;
const COORD_LIMIT = MECH_CURVE_COORD_LIMIT;
const TAU = 2 * Math.PI;
const DET_TOL = 1e-11;

export interface MechCurveStyle {
  id?: string;
  layer?: string;
  color?: string;
  lineType?: string;
  lineWeight?: string;
  visible?: boolean;
  locked?: boolean;
}

export type TtrTangentEntity = LineEntity | CircleEntity | ArcEntity;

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
  return { x: p.x, y: p.y };
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function dot(a: Point2D, b: Point2D): number {
  return a.x * b.x + a.y * b.y;
}

function cross(a: Point2D, b: Point2D): number {
  return a.x * b.y - a.y * b.x;
}

function cleanZero(v: number): number {
  return Math.abs(v) < 1e-15 ? 0 : v;
}

function makeId(explicitId?: string): string {
  if (explicitId && explicitId.trim().length > 0) {
    return explicitId;
  }
  return crypto.randomUUID();
}

export type StyledCircleEntity = CircleEntity & {
  lineType?: string;
  lineWeight?: string;
};

export type StyledArcEntity = ArcEntity & {
  lineType?: string;
  lineWeight?: string;
};

function buildCircleEntity(center: Point2D, radius: number, style?: MechCurveStyle): StyledCircleEntity {
  const checkedCenter = assertPoint(center, 'Tâm đường tròn');
  if (!Number.isFinite(radius) || radius <= EPS || radius > COORD_LIMIT) {
    throw new Error('Bán kính đường tròn phải hữu hạn, > 1e-7 mm và ≤ 1.000.000 mm.');
  }
  const entity: StyledCircleEntity = {
    id: makeId(style?.id),
    type: 'CIRCLE',
    center: { x: cleanZero(checkedCenter.x), y: cleanZero(checkedCenter.y) },
    radius,
    layer: style?.layer ?? '0',
    color: style?.color ?? '#ffffff',
    visible: style?.visible ?? true,
    locked: style?.locked ?? false,
  };
  if (style?.lineType !== undefined) entity.lineType = style.lineType;
  if (style?.lineWeight !== undefined) entity.lineWeight = style.lineWeight;
  return entity;
}

function buildArcEntity(
  center: Point2D,
  radius: number,
  startAngle: number,
  endAngle: number,
  style?: MechCurveStyle
): StyledArcEntity {
  const checkedCenter = assertPoint(center, 'Tâm cung tròn');
  if (!Number.isFinite(radius) || radius <= EPS || radius > COORD_LIMIT) {
    throw new Error('Bán kính cung tròn phải hữu hạn, > 1e-7 mm và ≤ 1.000.000 mm.');
  }
  const sAng = cleanZero(normalizeAngle(startAngle));
  const eAng = cleanZero(normalizeAngle(endAngle));
  const sweep = normalizeAngle(eAng - sAng);
  if (!Number.isFinite(sweep) || sweep <= MECH_CURVE_ANG_TOL || TAU - sweep <= MECH_CURVE_ANG_TOL) {
    throw new Error('Góc quét cung tròn suy biến (bằng 0° hoặc tròn kín 360°).');
  }
  const sp = arcPoint({ center: checkedCenter, radius }, sAng);
  const ep = arcPoint({ center: checkedCenter, radius }, eAng);
  assertPoint(sp, 'Điểm đầu cung tròn');
  assertPoint(ep, 'Điểm cuối cung tròn');

  const entity: StyledArcEntity = {
    id: makeId(style?.id),
    type: 'ARC',
    center: { x: cleanZero(checkedCenter.x), y: cleanZero(checkedCenter.y) },
    radius,
    startAngle: sAng,
    endAngle: eAng,
    layer: style?.layer ?? '0',
    color: style?.color ?? '#ffffff',
    visible: style?.visible ?? true,
    locked: style?.locked ?? false,
  };
  if (style?.lineType !== undefined) entity.lineType = style.lineType;
  if (style?.lineWeight !== undefined) entity.lineWeight = style.lineWeight;
  return entity;
}

// ============================================================================
// 1. CIRCLE Center-Diameter (C -> D)
// ============================================================================

/**
 * Create a `CircleEntity` from center point and exact diameter Ø.
 * Validates `2e-7 < diameter <= 2e6 mm` and stores exact `radius = diameter / 2`.
 */
export function createCircleByDiameter(
  center: Point2D,
  diameter: number,
  style?: MechCurveStyle
): StyledCircleEntity {
  const c = assertPoint(center, 'Tâm đường tròn');
  if (!Number.isFinite(diameter) || diameter <= 2 * EPS || diameter > 2 * COORD_LIMIT) {
    throw new Error(
      'Đường kính (Ø) đường tròn phải hữu hạn, > 2e-7 mm và ≤ 2.000.000 mm.'
    );
  }
  return buildCircleEntity(c, diameter / 2, style);
}

// ============================================================================
// 2. CIRCLE Tan-Tan-Radius (C -> TTR)
// ============================================================================

interface LineLocus {
  kind: 'line';
  origin: Point2D;
  unit: Point2D;
  normal: Point2D; // left unit normal of original line
  side: 1 | -1; // offset line is base + side * R * normal; tangency foot T = C - side * R * normal
}

interface CircleLocus {
  kind: 'circle';
  center: Point2D;
  origRadius: number;
  offsetRadius: number;
  /** Sign along unit(C - center) from center to tangency point T: +1 for external or inside-orig (r > R), -1 for enveloping (R > r). */
  tangentDirSign: 1 | -1;
}

type OffsetLocus = LineLocus | CircleLocus;

interface NormalizedTtrCurve {
  entity: TtrTangentEntity;
  kind: 'LINE' | 'CIRCLE' | 'ARC';
  // Line fields
  p1?: Point2D;
  p2?: Point2D;
  unit?: Point2D;
  normal?: Point2D;
  // Circle/Arc fields
  center?: Point2D;
  radius?: number;
}

function normalizeTtrEntity(entity: TtrTangentEntity, label: string): NormalizedTtrCurve {
  if (!entity || (entity.type !== 'LINE' && entity.type !== 'CIRCLE' && entity.type !== 'ARC')) {
    throw new Error(`${label} phải là LINE, CIRCLE hoặc ARC hợp lệ cho lệnh CIRCLE TTR.`);
  }
  if (entity.type === 'LINE') {
    const p1 = assertPoint(entity.start, `${label} (điểm đầu)`);
    const p2 = assertPoint(entity.end, `${label} (điểm cuối)`);
    const len = dist(p1, p2);
    if (!Number.isFinite(len) || len <= EPS) {
      throw new Error(`${label} là đoạn LINE suy biến (chiều dài ≤ 1e-7 mm).`);
    }
    const unit = { x: (p2.x - p1.x) / len, y: (p2.y - p1.y) / len };
    const normal = { x: -unit.y, y: unit.x };
    return { entity, kind: 'LINE', p1, p2, unit, normal };
  }

  const center = assertPoint(entity.center, `${label} (tâm)`);
  if (!Number.isFinite(entity.radius) || entity.radius <= EPS || entity.radius > COORD_LIMIT) {
    throw new Error(`${label} có bán kính không hợp lệ.`);
  }
  if (entity.type === 'ARC') {
    if (!Number.isFinite(entity.startAngle) || !Number.isFinite(entity.endAngle)) {
      throw new Error(`${label} có góc đầu/cuối không hợp lệ.`);
    }
    if (arcSweep(entity) <= MECH_CURVE_ANG_TOL) {
      throw new Error(`${label} là cung ARC suy biến.`);
    }
  }
  return { entity, kind: entity.type, center, radius: entity.radius };
}

function buildOffsetLoci(curve: NormalizedTtrCurve, radius: number): OffsetLocus[] {
  if (curve.kind === 'LINE') {
    const p1 = curve.p1!;
    const u = curve.unit!;
    const n = curve.normal!;
    return [
      {
        kind: 'line',
        origin: { x: p1.x + radius * n.x, y: p1.y + radius * n.y },
        unit: u,
        normal: n,
        side: 1,
      },
      {
        kind: 'line',
        origin: { x: p1.x - radius * n.x, y: p1.y - radius * n.y },
        unit: u,
        normal: n,
        side: -1,
      },
    ];
  }

  const center = curve.center!;
  const r = curve.radius!;
  const loci: OffsetLocus[] = [
    {
      kind: 'circle',
      center,
      origRadius: r,
      offsetRadius: r + radius,
      tangentDirSign: 1,
    },
  ];
  const diff = r - radius;
  if (Math.abs(diff) > EPS) {
    loci.push({
      kind: 'circle',
      center,
      origRadius: r,
      offsetRadius: Math.abs(diff),
      tangentDirSign: diff > 0 ? 1 : -1,
    });
  }
  return loci;
}

function tangencyPointForLocus(center: Point2D, locus: OffsetLocus, radius: number): Point2D | null {
  if (locus.kind === 'line') {
    return {
      x: center.x - locus.side * radius * locus.normal.x,
      y: center.y - locus.side * radius * locus.normal.y,
    };
  }
  const vx = center.x - locus.center.x;
  const vy = center.y - locus.center.y;
  const d = Math.hypot(vx, vy);
  if (d <= EPS) return null;
  const ux = (vx / d) * locus.tangentDirSign;
  const uy = (vy / d) * locus.tangentDirSign;
  return {
    x: locus.center.x + locus.origRadius * ux,
    y: locus.center.y + locus.origRadius * uy,
  };
}

function intersectTwoOffsetLoci(
  l1: OffsetLocus,
  l2: OffsetLocus,
  hintMid: Point2D
): Point2D[] {
  // Line vs Line
  if (l1.kind === 'line' && l2.kind === 'line') {
    const denom = cross(l1.unit, l2.unit);
    if (Math.abs(denom) > DET_TOL) {
      const delta = { x: l2.origin.x - l1.origin.x, y: l2.origin.y - l1.origin.y };
      const t = cross(delta, l2.unit) / denom;
      if (!Number.isFinite(t)) return [];
      return [{ x: l1.origin.x + t * l1.unit.x, y: l1.origin.y + t * l1.unit.y }];
    }
    // Parallel offset lines: they coincide iff perpendicular distance between them <= EPS
    const perpDist = Math.abs(
      cross(l1.unit, { x: l2.origin.x - l1.origin.x, y: l2.origin.y - l1.origin.y })
    );
    if (perpDist <= EPS) {
      // Exact fit between two parallel lines (2R == gap): project hintMid onto the coincident midline
      const t = dot({ x: hintMid.x - l1.origin.x, y: hintMid.y - l1.origin.y }, l1.unit);
      return [{ x: l1.origin.x + t * l1.unit.x, y: l1.origin.y + t * l1.unit.y }];
    }
    return [];
  }

  // Line vs Circle (handle symmetric order)
  if (l1.kind === 'line' && l2.kind === 'circle') {
    const fx = l1.origin.x - l2.center.x;
    const fy = l1.origin.y - l2.center.y;
    const sMid = -(fx * l1.unit.x + fy * l1.unit.y);
    const hx = l1.origin.x + sMid * l1.unit.x;
    const hy = l1.origin.y + sMid * l1.unit.y;
    const dPerp = Math.hypot(hx - l2.center.x, hy - l2.center.y);
    if (dPerp > l2.offsetRadius + EPS) return [];
    if (dPerp >= l2.offsetRadius - EPS) {
      return [{ x: hx, y: hy }];
    }
    const half = Math.sqrt(Math.max(0, l2.offsetRadius * l2.offsetRadius - dPerp * dPerp));
    return [
      { x: l1.origin.x + (sMid - half) * l1.unit.x, y: l1.origin.y + (sMid - half) * l1.unit.y },
      { x: l1.origin.x + (sMid + half) * l1.unit.x, y: l1.origin.y + (sMid + half) * l1.unit.y },
    ];
  }
  if (l1.kind === 'circle' && l2.kind === 'line') {
    return intersectTwoOffsetLoci(l2, l1, hintMid);
  }

  // Circle vs Circle
  const c1 = l1 as CircleLocus;
  const c2 = l2 as CircleLocus;
  const dx = c2.center.x - c1.center.x;
  const dy = c2.center.y - c1.center.y;
  const d = Math.hypot(dx, dy);

  if (d <= EPS) {
    // Concentric offset circles: infinite locus iff offset radii match within EPS
    if (Math.abs(c1.offsetRadius - c2.offsetRadius) <= EPS && c1.offsetRadius > EPS) {
      const hx = hintMid.x - c1.center.x;
      const hy = hintMid.y - c1.center.y;
      const hLen = Math.hypot(hx, hy);
      const ux = hLen > EPS ? hx / hLen : 1;
      const uy = hLen > EPS ? hy / hLen : 0;
      const rMid = (c1.offsetRadius + c2.offsetRadius) / 2;
      return [{ x: c1.center.x + rMid * ux, y: c1.center.y + rMid * uy }];
    }
    return [];
  }

  if (
    d > c1.offsetRadius + c2.offsetRadius + EPS ||
    d < Math.abs(c1.offsetRadius - c2.offsetRadius) - EPS
  ) {
    return [];
  }

  const proj =
    (c1.offsetRadius * c1.offsetRadius - c2.offsetRadius * c2.offsetRadius + d * d) / (2 * d);
  const h2 = c1.offsetRadius * c1.offsetRadius - proj * proj;
  const ux = dx / d;
  const uy = dy / d;
  const mx = c1.center.x + proj * ux;
  const my = c1.center.y + proj * uy;

  if (h2 <= EPS * EPS) {
    return [{ x: mx, y: my }];
  }
  const h = Math.sqrt(Math.max(0, h2));
  return [
    { x: mx - h * uy, y: my + h * ux },
    { x: mx + h * uy, y: my - h * ux },
  ];
}

function isTangencyOnArcSweep(curve: NormalizedTtrCurve, pt: Point2D): boolean {
  if (curve.kind !== 'ARC') return true;
  const arc = curve.entity as ArcEntity;
  const ang = normalizeAngle(Math.atan2(pt.y - arc.center.y, pt.x - arc.center.x));
  const angTol = Math.max(1e-6, EPS / Math.max(arc.radius, 1));
  const sweep = arcSweep(arc);
  const delta = normalizeAngle(ang - arc.startAngle);
  return angleOnArc(ang, arc) || delta <= sweep + angTol || TAU - delta <= angTol;
}

/**
 * Create a `CircleEntity` tangent to two curves (`LINE`, `CIRCLE`, `ARC`) with given `radius`.
 * Solves exact tangent offset loci and picks the candidate minimizing `||T1 - hint1|| + ||T2 - hint2||`
 * (preferring candidates whose `ARC` tangency points fall within the arc sweep).
 */
export function createCircleTanTanRadius(
  entity1: TtrTangentEntity,
  hint1: Point2D,
  entity2: TtrTangentEntity,
  hint2: Point2D,
  radius: number,
  style?: MechCurveStyle
): StyledCircleEntity {
  const c1 = normalizeTtrEntity(entity1, 'Đối tượng tiếp xúc 1');
  const c2 = normalizeTtrEntity(entity2, 'Đối tượng tiếp xúc 2');
  const h1 = assertPoint(hint1, 'Điểm gợi ý tiếp xúc 1');
  const h2 = assertPoint(hint2, 'Điểm gợi ý tiếp xúc 2');

  if (entity1 === entity2 || (entity1.id && entity2.id && entity1.id === entity2.id)) {
    throw new Error('CIRCLE TTR yêu cầu chọn hai đối tượng tiếp xúc phân biệt.');
  }

  if (!Number.isFinite(radius) || radius <= EPS || radius > COORD_LIMIT) {
    throw new Error('Bán kính CIRCLE TTR phải hữu hạn, > 1e-7 mm và ≤ 1.000.000 mm.');
  }

  // Explicit impossible geometry checks with clear Vietnamese diagnostics
  if (c1.kind === 'LINE' && c2.kind === 'LINE') {
    const parallel = Math.abs(cross(c1.unit!, c2.unit!)) <= DET_TOL;
    if (parallel) {
      const gap = Math.abs(cross(c1.unit!, { x: c2.p1!.x - c1.p1!.x, y: c2.p1!.y - c1.p1!.y }));
      if (gap <= EPS) {
        throw new Error('Hai đường thẳng trùng nhau; không xác định được đường tròn TTR duy nhất.');
      }
      if (2 * radius < gap - EPS) {
        throw new Error(
          `Không tồn tại đường tròn TTR với bán kính R=${radius} mm (2R nhỏ hơn khoảng cách ${gap.toFixed(4)} mm giữa hai đường thẳng song song).`
        );
      }
      if (2 * radius > gap + EPS) {
        throw new Error(
          `Không tồn tại đường tròn TTR tiếp xúc đồng thời hai đường thẳng song song cách nhau ${gap.toFixed(4)} mm với R=${radius} mm (yêu cầu 2R = khoảng cách).`
        );
      }
    }
  } else if (c1.kind !== 'LINE' && c2.kind !== 'LINE') {
    const centerDist = dist(c1.center!, c2.center!);
    const minSep = centerDist - c1.radius! - c2.radius!;
    if (minSep > EPS && 2 * radius < minSep - EPS) {
      throw new Error(
        `Không tồn tại đường tròn TTR với bán kính R=${radius} mm (2R nhỏ hơn khoảng hở ${minSep.toFixed(4)} mm giữa hai đường tròn/cung tròn).`
      );
    }
  }

  const loci1 = buildOffsetLoci(c1, radius);
  const loci2 = buildOffsetLoci(c2, radius);
  const hintMid: Point2D = { x: (h1.x + h2.x) / 2, y: (h1.y + h2.y) / 2 };

  interface TtrCandidate {
    center: Point2D;
    t1: Point2D;
    t2: Point2D;
    inArcSweep: boolean;
    score: number;
    centerTie: number;
  }

  const candidates: TtrCandidate[] = [];
  const tangencyResidualTol = Math.max(1e-4, radius * 1e-6);

  for (const l1 of loci1) {
    for (const l2 of loci2) {
      const centers = intersectTwoOffsetLoci(l1, l2, hintMid);
      for (const center of centers) {
        if (!isValidPoint(center)) continue;
        const t1 = tangencyPointForLocus(center, l1, radius);
        const t2 = tangencyPointForLocus(center, l2, radius);
        if (!t1 || !t2 || !isValidPoint(t1) || !isValidPoint(t2)) continue;

        // Verify analytical tangency distance == radius within tight tolerance
        if (
          Math.abs(dist(center, t1) - radius) > tangencyResidualTol ||
          Math.abs(dist(center, t2) - radius) > tangencyResidualTol
        ) {
          continue;
        }

        // Deduplicate coincident centers
        if (
          candidates.some(
            (existing) =>
              dist(existing.center, center) <= 1e-5 &&
              dist(existing.t1, t1) <= 1e-5 &&
              dist(existing.t2, t2) <= 1e-5
          )
        ) {
          continue;
        }

        const inArcSweep = isTangencyOnArcSweep(c1, t1) && isTangencyOnArcSweep(c2, t2);
        const score = dist(t1, h1) + dist(t2, h2);
        const centerTie = dist(center, hintMid);
        candidates.push({ center, t1, t2, inArcSweep, score, centerTie });
      }
    }
  }

  if (candidates.length === 0) {
    throw new Error(
      `Không tồn tại đường tròn tiếp xúc với cả hai đối tượng ở bán kính R=${radius} mm.`
    );
  }

  // Prefer candidates whose ARC tangency points lie within the active arc sweep;
  // fall back to nearest valid tangent locus when no in-sweep tangency exists.
  const inSweepCandidates = candidates.filter((c) => c.inArcSweep);
  const pool = inSweepCandidates.length > 0 ? inSweepCandidates : candidates;

  pool.sort((a, b) => {
    if (Math.abs(a.score - b.score) > 1e-7) return a.score - b.score;
    return a.centerTie - b.centerTie;
  });

  const best = pool[0];
  return buildCircleEntity(best.center, radius, style);
}

// ============================================================================
// 3. ARC Center-Start-End (CSE)
// ============================================================================

/**
 * Create an `ArcEntity` from `center`, `startPt`, and `endPt` ray direction.
 * - Radius `R = ||startPt - center|| > 1e-7 mm`.
 * - Projects `endPt` onto the circle `(center, R)` along `atan2(endPt - center)`.
 * - MiniCAD `ArcEntity` always sweeps CCW `startAngle -> endAngle` in `[0, 2π)`;
 *   when `clockwise === true`, swaps `(startAngle, endAngle)` so the CCW sweep
 *   traces the exact requested CW arc between `startPt` and the projected `endPt`.
 */
export function createArcCenterStartEnd(
  center: Point2D,
  startPt: Point2D,
  endPt: Point2D,
  clockwise = false,
  style?: MechCurveStyle
): StyledArcEntity {
  const c = assertPoint(center, 'Tâm cung ARC (CSE)');
  const s = assertPoint(startPt, 'Điểm đầu cung ARC (CSE)');
  const e = assertPoint(endPt, 'Điểm cuối cung ARC (CSE)');

  const radius = dist(c, s);
  if (!Number.isFinite(radius) || radius <= EPS || radius > COORD_LIMIT) {
    throw new Error('Khoảng cách từ tâm đến điểm đầu ARC (CSE) phải > 1e-7 mm và ≤ 1.000.000 mm.');
  }

  const endRayLen = dist(c, e);
  if (!Number.isFinite(endRayLen) || endRayLen <= EPS) {
    throw new Error('Điểm cuối cung ARC (CSE) không được trùng tâm đường tròn.');
  }

  const aStart = normalizeAngle(Math.atan2(s.y - c.y, s.x - c.x));
  const aEnd = normalizeAngle(Math.atan2(e.y - c.y, e.x - c.x));

  const sweep = clockwise ? normalizeAngle(aStart - aEnd) : normalizeAngle(aEnd - aStart);
  if (sweep <= MECH_CURVE_ANG_TOL || TAU - sweep <= MECH_CURVE_ANG_TOL) {
    throw new Error(
      'Cung ARC (CSE) suy biến: điểm đầu và tia kết thúc trùng góc (góc quét 0° hoặc 360°).'
    );
  }

  return clockwise
    ? buildArcEntity(c, radius, aEnd, aStart, style)
    : buildArcEntity(c, radius, aStart, aEnd, style);
}

// ============================================================================
// 4. ARC Start-End-Radius (SER)
// ============================================================================

/**
 * Create an `ArcEntity` from `startPt`, `endPt`, and signed `signedRadius`.
 * - Chord `c = ||endPt - startPt|| > 1e-7 mm`.
 * - Rejects `|signedRadius| < c / 2 - 1e-7` (clamping `|R| >= c / 2` within `1e-7` for exact semicircles).
 * - `signedRadius > 0`: selects minor CCW arc (`sweep <= π` from `startPt` to `endPt`).
 * - `signedRadius < 0`: selects major CCW arc (`sweep > π` from `startPt` to `endPt`).
 */
export function createArcStartEndRadius(
  startPt: Point2D,
  endPt: Point2D,
  signedRadius: number,
  style?: MechCurveStyle
): StyledArcEntity {
  const s = assertPoint(startPt, 'Điểm đầu cung ARC (SER)');
  const e = assertPoint(endPt, 'Điểm cuối cung ARC (SER)');

  const chord = dist(s, e);
  if (!Number.isFinite(chord) || chord <= EPS) {
    throw new Error('Hai điểm đầu và cuối của ARC (SER) phải cách nhau > 1e-7 mm.');
  }

  if (
    !Number.isFinite(signedRadius) ||
    Math.abs(signedRadius) <= EPS ||
    Math.abs(signedRadius) > COORD_LIMIT
  ) {
    throw new Error('Bán kính ARC (SER) phải hữu hạn, |R| > 1e-7 mm và ≤ 1.000.000 mm.');
  }

  const absR = Math.abs(signedRadius);
  const halfChord = chord / 2;
  if (absR < halfChord - EPS) {
    throw new Error(
      `Bán kính |R|=${absR} mm quá nhỏ cho dây cung dài ${chord.toFixed(4)} mm (yêu cầu |R| ≥ ${halfChord.toFixed(4)} mm).`
    );
  }

  const radius = Math.max(absR, halfChord);
  const midX = (s.x + e.x) / 2;
  const midY = (s.y + e.y) / 2;
  const ux = (e.x - s.x) / chord;
  const uy = (e.y - s.y) / chord;
  // Left unit normal of chord start -> end: center on left gives minor CCW arc (sweep <= π),
  // center on right gives major CCW arc (sweep > π).
  const nx = -uy;
  const ny = ux;
  const h = Math.sqrt(Math.max(0, radius * radius - halfChord * halfChord));
  const side = signedRadius > 0 ? 1 : -1;

  const center: Point2D = {
    x: midX + side * h * nx,
    y: midY + side * h * ny,
  };
  assertPoint(center, 'Tâm cung ARC (SER)');

  const startAngle = normalizeAngle(Math.atan2(s.y - center.y, s.x - center.x));
  const endAngle = normalizeAngle(Math.atan2(e.y - center.y, e.x - center.x));

  return buildArcEntity(center, radius, startAngle, endAngle, style);
}
