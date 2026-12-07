/**
 * Regular Polygon, PLINE Line/Arc Bulge & Sheet-Metal Oblong Slot Builders
 * (Clean-Room TypeScript)
 *
 * Contracts:
 * - #16 F-POLYGON-REGULAR (`POLYGON` / `POL`)
 * - #19 F-PLINE-ARC-SLOT (`PLINE` Line/Arc sub-mode & `SLOT` helper)
 *
 * Explicit tolerances:
 * - POLYGON_EPS = 1e-7 mm
 * - POLYGON_COORD_LIMIT = 1e6 mm
 * - ANG_TOL = 1e-9 rad
 * - BULGE_EPS = 1e-9
 */

import type { Point2D, PolylineEntity, PolylineVertex } from '../../lib/dxf-editor/types';
import { ANG_TOL, BULGE_EPS, GEOM_EPS, bulgeToArc } from './bulgeGeometry';

export const POLYGON_EPS = GEOM_EPS; // 1e-7 mm
export const POLYGON_COORD_LIMIT = 1e6; // ±1,000,000 mm
export const POLYGON_MIN_SIDES = 3;
export const POLYGON_MAX_SIDES = 1024;

export type PolygonMode = 'inscribed' | 'circumscribed' | 'edge';
export type PlineSegmentMode = 'line' | 'arc';
export type SlotLengthMode = 'centerToCenter' | 'overall';

export type StyledPolylineEntity = PolylineEntity & {
  lineType?: string;
  lineWeight?: string;
};

export interface RegularPolygonParams {
  sides: number;
  mode: PolygonMode;
  center?: Point2D;
  radius?: number;
  angleDeg?: number;
  edgeStart?: Point2D;
  edgeEnd?: Point2D;
  layer: string;
  color: string;
  lineType?: string;
  lineWeight?: string;
}

export interface AppendPlineSegmentOptions {
  mode: PlineSegmentMode;
  fallbackDirectionDeg?: number;
  explicitBulge?: number;
}

export interface ClosedPlineVerticesResult {
  vertices: PolylineVertex[];
  closed: true;
}

export interface OblongSlotParams {
  center: Point2D;
  lengthMode: SlotLengthMode;
  length: number;
  width: number;
  angleDeg: number;
  layer: string;
  color: string;
  lineType?: string;
  lineWeight?: string;
}

function isValidPoint(p: Point2D | null | undefined): p is Point2D {
  return (
    !!p &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    Math.abs(p.x) <= POLYGON_COORD_LIMIT &&
    Math.abs(p.y) <= POLYGON_COORD_LIMIT
  );
}

function checkedPoint(p: Point2D, context: string): Point2D {
  if (!isValidPoint(p)) {
    throw new Error(`${context}: tọa độ vượt giới hạn hợp lệ ±1.000.000 mm.`);
  }
  return { x: p.x, y: p.y };
}

function wrapSignedAngle(rad: number): number {
  const tau = 2 * Math.PI;
  let a = ((rad + Math.PI) % tau + tau) % tau - Math.PI;
  if (a <= -Math.PI) a += tau;
  return a;
}

// ============================================
// #16 F-POLYGON-REGULAR
// ============================================

/**
 * Creates a closed regular N-gon (`3 <= N <= 1024`) as a standard `PolylineEntity`
 * with `bulge = 0` on all vertices.
 *
 * - `inscribed`: circumradius `R_v = radius`, vertices at `angleRad + 2πk / N`
 * - `circumscribed`: apothem `R_af = radius` (Across-Flats `AF = 2 * radius`),
 *   `R_v = R_af / cos(π / N)`, vertex phase offset `+π / N` so flat midpoint normal sits at `angleRad`
 * - `edge`: first edge `edgeStart -> edgeEnd`, stepping `+2π / N` CCW around the closed loop
 */
export function createRegularPolygon(params: RegularPolygonParams): StyledPolylineEntity {
  const {
    sides,
    mode,
    center,
    radius,
    angleDeg = 0,
    edgeStart,
    edgeEnd,
    layer,
    color,
    lineType,
    lineWeight,
  } = params;

  if (
    !Number.isInteger(sides) ||
    sides < POLYGON_MIN_SIDES ||
    sides > POLYGON_MAX_SIDES
  ) {
    throw new Error(
      `Số cạnh đa giác (Sides) phải là số nguyên trong khoảng [${POLYGON_MIN_SIDES}, ${POLYGON_MAX_SIDES}].`
    );
  }
  if (!Number.isFinite(angleDeg)) {
    throw new Error('Góc xoay đa giác không hợp lệ.');
  }

  const vertices: PolylineVertex[] = [];
  const stepRad = (2 * Math.PI) / sides;

  if (mode === 'inscribed' || mode === 'circumscribed') {
    if (!isValidPoint(center)) {
      throw new Error('Tâm đa giác không hợp lệ hoặc vượt giới hạn ±1.000.000 mm.');
    }
    if (
      radius === undefined ||
      !Number.isFinite(radius) ||
      radius <= POLYGON_EPS ||
      radius > POLYGON_COORD_LIMIT
    ) {
      throw new Error(
        mode === 'circumscribed'
          ? 'Bán kính nội tiếp (AF ÷ 2) của đa giác phải > 1e-7 mm.'
          : 'Bán kính ngoại tiếp (Radius) của đa giác phải > 1e-7 mm.'
      );
    }

    const angleRad = (angleDeg * Math.PI) / 180;
    const vertexRadius =
      mode === 'circumscribed' ? radius / Math.cos(Math.PI / sides) : radius;
    const phaseOffset = mode === 'circumscribed' ? Math.PI / sides : 0;

    if (!Number.isFinite(vertexRadius) || vertexRadius > POLYGON_COORD_LIMIT * 2) {
      throw new Error('Bán kính đỉnh đa giác vượt giới hạn tọa độ ±1.000.000 mm.');
    }

    for (let k = 0; k < sides; k++) {
      const theta = angleRad + phaseOffset + k * stepRad;
      const pt = checkedPoint(
        {
          x: center.x + vertexRadius * Math.cos(theta),
          y: center.y + vertexRadius * Math.sin(theta),
        },
        'Polygon'
      );
      vertices.push({ x: pt.x, y: pt.y, bulge: 0 });
    }
  } else if (mode === 'edge') {
    if (!isValidPoint(edgeStart) || !isValidPoint(edgeEnd)) {
      throw new Error('Điểm đầu/cuối cạnh Edge không hợp lệ hoặc vượt giới hạn ±1.000.000 mm.');
    }
    const dx = edgeEnd.x - edgeStart.x;
    const dy = edgeEnd.y - edgeStart.y;
    const edgeLen = Math.hypot(dx, dy);
    if (!Number.isFinite(edgeLen) || edgeLen <= POLYGON_EPS) {
      throw new Error('Độ dài cạnh Edge của đa giác phải lớn hơn 1e-7 mm.');
    }

    // Solve exact circumcenter to the left (CCW interior) of edgeStart -> edgeEnd so
    // high-side counts (up to N = 1024) stay drift-free around the entire loop.
    const ux = dx / edgeLen;
    const uy = dy / edgeLen;
    const leftNx = -uy;
    const leftNy = ux;
    const halfEdge = edgeLen / 2;
    const halfSector = Math.PI / sides;
    const apothem = halfEdge / Math.tan(halfSector);
    const circumRadius = halfEdge / Math.sin(halfSector);

    const cx = (edgeStart.x + edgeEnd.x) / 2 + apothem * leftNx;
    const cy = (edgeStart.y + edgeEnd.y) / 2 + apothem * leftNy;
    const startTheta = Math.atan2(edgeStart.y - cy, edgeStart.x - cx);

    vertices.push({ x: edgeStart.x, y: edgeStart.y, bulge: 0 });
    vertices.push({ x: edgeEnd.x, y: edgeEnd.y, bulge: 0 });

    for (let k = 2; k < sides; k++) {
      const theta = startTheta + k * stepRad;
      const pt = checkedPoint(
        {
          x: cx + circumRadius * Math.cos(theta),
          y: cy + circumRadius * Math.sin(theta),
        },
        'Polygon Edge'
      );
      vertices.push({ x: pt.x, y: pt.y, bulge: 0 });
    }
  } else {
    throw new Error(`Chế độ tạo đa giác không hợp lệ: ${String(mode)}.`);
  }

  return {
    id: crypto.randomUUID(),
    type: 'POLYLINE',
    vertices,
    closed: true,
    layer,
    color,
    visible: true,
    locked: false,
    ...(lineType !== undefined ? { lineType } : {}),
    ...(lineWeight !== undefined ? { lineWeight } : {}),
  };
}

// ============================================
// #19 F-PLINE-ARC-SLOT — PLINE Arc Bulge Helpers
// ============================================

/**
 * Computes the outgoing tangent angle (radians, CCW from +X) at the end (`p2`) of a
 * straight or bulged polyline segment `(p1 -> p2, bulge)`.
 */
export function getSegmentEndTangentAngle(
  p1: Point2D,
  p2: Point2D,
  bulge?: number
): number | null {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  if (Math.hypot(dx, dy) <= POLYGON_EPS) {
    return null;
  }
  const chordAngle = Math.atan2(dy, dx);
  if (bulge === undefined || !Number.isFinite(bulge) || Math.abs(bulge) <= BULGE_EPS) {
    return chordAngle;
  }
  // Start tangent = chordAngle - 2*atan(b); end tangent = chordAngle + 2*atan(b)
  const halfSweep = 2 * Math.atan(bulge);
  return wrapSignedAngle(chordAngle + halfSweep);
}

/**
 * Computes the outgoing tangent angle at the tip of an in-progress open polyline.
 * Returns `null` when fewer than 2 vertices exist.
 */
export function getPolylineEndTangentAngle(
  vertices: readonly PolylineVertex[]
): number | null {
  if (vertices.length < 2) {
    return null;
  }
  const prev = vertices[vertices.length - 2];
  const last = vertices[vertices.length - 1];
  return getSegmentEndTangentAngle(prev, last, prev.bulge);
}

/**
 * Computes exact DXF `bulge = tan(Δθ / 4)` for a `PLINE` `Arc (A)` segment from `from` to `to`.
 *
 * - If `prevTangentAngleRad` is provided and finite, solves the unique circular arc tangent
 *   to `prevTangentAngleRad` at `from` passing through `to`.
 * - Otherwise, if `fallbackDirectionDeg` is finite, uses it as the start tangent direction.
 * - Otherwise (no prior segment and no fallback direction), returns `+1` (CCW semicircle).
 * - Returns `0` for degenerate collinear (`0°`) or direct-reversal (`±180°`) chords.
 */
export function computePlineArcBulge(
  from: Point2D,
  to: Point2D,
  prevTangentAngleRad?: number | null,
  fallbackDirectionDeg?: number
): number {
  if (!isValidPoint(from) || !isValidPoint(to)) {
    throw new Error('PLINE Arc: điểm đầu hoặc điểm cuối vượt giới hạn ±1.000.000 mm.');
  }
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.hypot(dx, dy) <= POLYGON_EPS) {
    return 0;
  }

  let startTangentRad: number | null = null;
  if (
    prevTangentAngleRad !== undefined &&
    prevTangentAngleRad !== null &&
    Number.isFinite(prevTangentAngleRad)
  ) {
    startTangentRad = prevTangentAngleRad;
  } else if (fallbackDirectionDeg !== undefined && Number.isFinite(fallbackDirectionDeg)) {
    startTangentRad = (fallbackDirectionDeg * Math.PI) / 180;
  }

  if (startTangentRad === null) {
    // No incoming segment or explicit direction: default to a CCW semicircle (Δθ = +π).
    return 1;
  }

  const chordAngle = Math.atan2(dy, dx);
  // Half of the signed sweep equals the signed angle from start tangent to chord.
  const halfSweep = wrapSignedAngle(chordAngle - startTangentRad);

  if (Math.abs(halfSweep) <= ANG_TOL) {
    return 0;
  }
  if (Math.abs(Math.abs(halfSweep) - Math.PI) <= 1e-6) {
    // Target lies directly behind the start tangent line; no finite tangent circle exists.
    return 0;
  }

  const bulge = Math.tan(halfSweep / 2);
  return Number.isFinite(bulge) ? bulge : 0;
}

/**
 * Pure helper appending a `Line` (`bulge = 0`) or `Arc` (`bulge = tan(Δθ / 4)`) segment
 * to an in-progress polyline vertex list.
 */
export function appendPlineSegment(
  vertices: readonly PolylineVertex[],
  nextPoint: Point2D,
  options: AppendPlineSegmentOptions
): PolylineVertex[] {
  const checkedNext = checkedPoint(nextPoint, 'PLINE');

  if (vertices.length === 0) {
    return [{ x: checkedNext.x, y: checkedNext.y, bulge: 0 }];
  }

  const last = vertices[vertices.length - 1];
  if (Math.hypot(checkedNext.x - last.x, checkedNext.y - last.y) <= POLYGON_EPS) {
    throw new Error('PLINE: điểm mới trùng với đỉnh cuối hiện tại (khoảng cách <= 1e-7 mm).');
  }

  const cloned: PolylineVertex[] = vertices.map((v) =>
    v.bulge !== undefined ? { x: v.x, y: v.y, bulge: v.bulge } : { x: v.x, y: v.y, bulge: 0 }
  );

  let bulge = 0;
  if (options.mode === 'arc') {
    if (options.explicitBulge !== undefined && Number.isFinite(options.explicitBulge)) {
      bulge = options.explicitBulge;
    } else {
      const prevTangent = getPolylineEndTangentAngle(cloned);
      bulge = computePlineArcBulge(
        last,
        checkedNext,
        prevTangent,
        options.fallbackDirectionDeg
      );
    }
  }

  cloned[cloned.length - 1] = {
    x: last.x,
    y: last.y,
    bulge,
  };
  cloned.push({ x: checkedNext.x, y: checkedNext.y, bulge: 0 });
  return cloned;
}

/**
 * Pure step-Undo (`U`) helper removing the most recently added vertex and resetting
 * the new trailing vertex's bulge to `0`.
 */
export function undoLastPlineVertex(
  vertices: readonly PolylineVertex[]
): PolylineVertex[] {
  if (vertices.length === 0) {
    return [];
  }
  const sliced = vertices.slice(0, -1).map((v) =>
    v.bulge !== undefined ? { x: v.x, y: v.y, bulge: v.bulge } : { x: v.x, y: v.y, bulge: 0 }
  );
  if (sliced.length > 0) {
    sliced[sliced.length - 1] = {
      x: sliced[sliced.length - 1].x,
      y: sliced[sliced.length - 1].y,
      bulge: 0,
    };
  }
  return sliced;
}

/**
 * Pure Close (`C`) helper closing an in-progress polyline with either a straight closing
 * segment (`line`) or tangent closing arc (`arc`).
 */
export function closePlineVertices(
  vertices: readonly PolylineVertex[],
  closingMode: PlineSegmentMode = 'line',
  fallbackDirectionDeg?: number
): ClosedPlineVerticesResult {
  if (vertices.length < 2) {
    throw new Error('Không thể khép kín Polyline khi có ít hơn 2 đỉnh.');
  }

  const cloned: PolylineVertex[] = vertices.map((v) =>
    v.bulge !== undefined ? { x: v.x, y: v.y, bulge: v.bulge } : { x: v.x, y: v.y, bulge: 0 }
  );

  // If the last vertex already coincides with the first vertex, strip the duplicate closing point.
  const first = cloned[0];
  const last = cloned[cloned.length - 1];
  if (Math.hypot(last.x - first.x, last.y - first.y) <= POLYGON_EPS) {
    if (cloned.length < 3) {
      throw new Error('Polyline khép kín bị suy biến (đỉnh đầu và cuối trùng nhau).');
    }
    cloned.pop();
    return { vertices: cloned, closed: true };
  }

  // A 2-vertex closed loop is only geometrically valid if at least one of its 2 segments is curved.
  const hasExistingArc = cloned.some((v, idx) => {
    if (idx === cloned.length - 1) return false;
    return bulgeToArc(v, cloned[idx + 1], v.bulge) !== null;
  });
  if (cloned.length === 2 && closingMode === 'line' && !hasExistingArc) {
    throw new Error('Polyline kín dạng đoạn thẳng cần tối thiểu 3 đỉnh.');
  }

  let closingBulge = 0;
  if (closingMode === 'arc') {
    const prevTangent = getPolylineEndTangentAngle(cloned);
    closingBulge = computePlineArcBulge(last, first, prevTangent, fallbackDirectionDeg);
  }

  cloned[cloned.length - 1] = {
    x: last.x,
    y: last.y,
    bulge: closingBulge,
  };

  return { vertices: cloned, closed: true };
}

// ============================================
// #19 F-PLINE-ARC-SLOT — Sheet-Metal Oblong Slot
// ============================================

/**
 * Generates a sheet-metal oblong slot cutout as a single closed 4-vertex `PolylineEntity`
 * rotated by `angleDeg` around `center`, with alternating straight sides (`bulge = 0`)
 * and semicircular caps (`bulge = +1`, `R = width / 2`).
 */
export function createOblongSlot(params: OblongSlotParams): StyledPolylineEntity {
  const {
    center,
    lengthMode,
    length,
    width,
    angleDeg,
    layer,
    color,
    lineType,
    lineWeight,
  } = params;

  if (!isValidPoint(center)) {
    throw new Error('Tâm Slot không hợp lệ hoặc vượt giới hạn ±1.000.000 mm.');
  }
  if (!Number.isFinite(width) || width <= POLYGON_EPS || width > POLYGON_COORD_LIMIT) {
    throw new Error('Chiều rộng Slot (Width) phải > 1e-7 mm và <= 1.000.000 mm.');
  }
  if (!Number.isFinite(length) || length > POLYGON_COORD_LIMIT) {
    throw new Error('Chiều dài Slot (Length) không hợp lệ.');
  }
  if (!Number.isFinite(angleDeg)) {
    throw new Error('Góc xoay Slot không hợp lệ.');
  }

  let centerToCenter: number;
  if (lengthMode === 'centerToCenter') {
    if (length < POLYGON_EPS) {
      throw new Error(
        'Khoảng cách tâm-tới-tâm (Center-to-Center) của Slot phải >= 1e-7 mm.'
      );
    }
    centerToCenter = length;
  } else if (lengthMode === 'overall') {
    if (length <= width + POLYGON_EPS) {
      throw new Error(
        'Chiều dài tổng thể (Overall Length) của Slot phải lớn hơn chiều rộng (Width).'
      );
    }
    centerToCenter = length - width;
  } else {
    throw new Error(`Chế độ chiều dài Slot không hợp lệ: ${String(lengthMode)}.`);
  }

  const halfSpan = centerToCenter / 2;
  const radius = width / 2;
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const transformLocal = (lx: number, ly: number): Point2D =>
    checkedPoint(
      {
        x: center.x + lx * cos - ly * sin,
        y: center.y + lx * sin + ly * cos,
      },
      'Oblong Slot'
    );

  // Verify extreme cap tips also lie within coordinate bounds.
  transformLocal(halfSpan + radius, 0);
  transformLocal(-(halfSpan + radius), 0);

  // CCW loop: bottom straight (b=0) -> right cap (b=+1) -> top straight (b=0) -> left cap (b=+1)
  const v0 = transformLocal(-halfSpan, -radius);
  const v1 = transformLocal(halfSpan, -radius);
  const v2 = transformLocal(halfSpan, radius);
  const v3 = transformLocal(-halfSpan, radius);

  const vertices: PolylineVertex[] = [
    { x: v0.x, y: v0.y, bulge: 0 },
    { x: v1.x, y: v1.y, bulge: 1 },
    { x: v2.x, y: v2.y, bulge: 0 },
    { x: v3.x, y: v3.y, bulge: 1 },
  ];

  return {
    id: crypto.randomUUID(),
    type: 'POLYLINE',
    vertices,
    closed: true,
    layer,
    color,
    visible: true,
    locked: false,
    ...(lineType !== undefined ? { lineType } : {}),
    ...(lineWeight !== undefined ? { lineWeight } : {}),
  };
}
