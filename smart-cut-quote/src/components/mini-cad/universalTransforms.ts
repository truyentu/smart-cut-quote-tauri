/**
 * Reference / Align Transforms & Universal 16-Entity Transform Engine (Clean-Room TypeScript)
 *
 * Contracts (`CAD-WORKFLOW-COMPLETION-B01`):
 * - #29 F-REFERENCE-ALIGN-TRANSFORMS:
 *   - `SCALE` Reference (`SC` -> `R`): `k = L_new / L_ref` (scalar or point-based)
 *   - `ROTATE` Reference (`RO` -> `R`): `Δθ = θ_new - θ_ref` (angle or point-based)
 *   - `Copy (C)` clone option across transforms
 *   - 2-point-pair `ALIGN (AL)`: `P' = d1 + k * R(Δθ) * (P - s1)` with optional uniform scale
 * - #30 F-CROSS-ENTITY-MIRRTEXT:
 *   - Universal matrix across all 16 `AnyCadEntity` kinds (`LINE`, `CIRCLE`, `ARC`,
 *     bulged `POLYLINE`, `ELLIPSE`, `SPLINE`, `XLINE`, `RAY`, `TEXT`, `MTEXT`,
 *     `DIMENSION`, `MLEADER`, `HATCH`, `INSERT`, `CENTERMARK`, `CENTERLINE`)
 *   - `MIRRTEXT = 0` (default): reflects anchor/leader/extension geometry while keeping
 *     text glyphs upright & readable left-to-right (`rotation ∈ (-π/2, π/2]`)
 *   - `MIRRTEXT = 1`: mirrors text `rotation` literally (`2 * axisAngle - rotation`)
 *   - Strict structural validation rejecting malformed/opaque/3D entities atomically
 *     (preserves `transformRuntime.test.tsx` malformed `{...circle, type:'TEXT'}` guard!)
 *
 * Explicit tolerances:
 * - UNIVERSAL_XFORM_EPS = 1e-7 mm
 * - UNIVERSAL_XFORM_COORD_LIMIT = 1e6 mm (±1,000,000 mm)
 * - UNIVERSAL_XFORM_ANG_TOL = 1e-9 rad
 */

import type {
  ArcEntity,
  CircleEntity,
  LineEntity,
  Point2D,
  PolylineEntity,
  PolylineVertex,
} from '../../lib/dxf-editor/types';
import { ANG_TOL, BULGE_EPS, GEOM_EPS, normalizeAngle } from './bulgeGeometry';
import { arcPoint, arcSweep } from './curveGeometry';
import { computeDimensionGeometry } from './annotationEngine';
import { ellipseSweep, isFullEllipse } from './ellipseSplineGeometry';
import type {
  AnyCadEntity,
  CenterLineCadEntity,
  CenterMarkCadEntity,
  DimensionCadEntity,
  EllipseCadEntity,
  HatchCadEntity,
  HatchLoop,
  InsertCadEntity,
  MLeaderCadEntity,
  MTextCadEntity,
  RayCadEntity,
  SplineCadEntity,
  TextCadEntity,
  XLineCadEntity,
} from './cadEntities';

export const UNIVERSAL_XFORM_EPS = GEOM_EPS; // 1e-7 mm
export const UNIVERSAL_XFORM_COORD_LIMIT = 1e6; // ±1,000,000 mm
export const UNIVERSAL_XFORM_ANG_TOL = ANG_TOL; // 1e-9 rad

const EPS = UNIVERSAL_XFORM_EPS;
const COORD_LIMIT = UNIVERSAL_XFORM_COORD_LIMIT;
const TAU = 2 * Math.PI;
const HALF_PI = Math.PI / 2;

export interface Align2DTransform {
  source1: Point2D;
  dest1: Point2D;
  source2: Point2D;
  dest2: Point2D;
  translation: Point2D;
  rotationRad: number;
  rotationDeg: number;
  scale: number;
  scaleToFit: boolean;
  noOp: boolean;
}

export interface MirrorEntityOptions {
  mirrtext?: 0 | 1;
}

export interface ApplyAlignOptions {
  copy?: boolean;
}

export type UniversalTransformRequest =
  | {
      tool: 'move' | 'translate';
      dx?: number;
      dy?: number;
      base?: Point2D;
      target?: Point2D;
      copy?: boolean;
    }
  | {
      tool: 'rotate';
      base: Point2D;
      /** Rotation angle in radians (CCW positive). Takes precedence over `value` / `valueDeg`. */
      angleRad?: number;
      /** Rotation angle in degrees (CCW positive). */
      valueDeg?: number;
      /** Alias for `valueDeg` matching legacy `TransformRequest`. */
      value?: number;
      copy?: boolean;
    }
  | {
      tool: 'scale';
      base: Point2D;
      /** Uniform scale factor (> 0). Takes precedence over `value`. */
      factor?: number;
      /** Alias for `factor` matching legacy `TransformRequest`. */
      value?: number;
      copy?: boolean;
    }
  | {
      tool: 'mirror';
      base: Point2D;
      axisEnd: Point2D;
      mirrtext?: 0 | 1;
      copy?: boolean;
    }
  | {
      tool: 'align';
      source1: Point2D;
      dest1: Point2D;
      source2: Point2D;
      dest2: Point2D;
      scaleToFit: boolean;
      copy?: boolean;
    };

export interface UniversalTransformResult<T extends AnyCadEntity = AnyCadEntity> {
  entities: T[];
  noOp: boolean;
}

// ============================================================================
// Internal Math & Structural Validation Helpers
// ============================================================================

function cleanZero(v: number): number {
  return Math.abs(v) < 1e-14 ? 0 : v;
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function isValidCoord(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= COORD_LIMIT;
}

function isValidPoint(p: unknown): p is Point2D {
  if (!p || typeof p !== 'object') return false;
  const rec = p as Record<string, unknown>;
  if (!isValidCoord(rec.x) || !isValidCoord(rec.y)) return false;
  // Reject 3D / opaque Z payloads on Point2D
  if ('z' in rec && rec.z !== undefined) return false;
  return true;
}

function isValidPolylineVertex(v: unknown): v is PolylineVertex {
  if (!v || typeof v !== 'object') return false;
  const rec = v as Record<string, unknown>;
  if (!isValidCoord(rec.x) || !isValidCoord(rec.y)) return false;
  if ('z' in rec && rec.z !== undefined) return false;
  if (rec.bulge !== undefined && (typeof rec.bulge !== 'number' || !Number.isFinite(rec.bulge))) {
    return false;
  }
  return true;
}

function isPointLike(v: unknown): v is Point2D {
  return !!v && typeof v === 'object' && 'x' in v && 'y' in v;
}

function normalizeSignedAngle(rad: number): number {
  let a = ((rad % TAU) + TAU) % TAU;
  if (a > Math.PI) a -= TAU;
  return cleanZero(a);
}

/**
 * Normalizes any angle (radians) into the upright left-to-right readable interval `(-π/2, π/2]`.
 * Matches ISO-25 / AutoCAD `MIRRTEXT = 0` convention (`+π/2` vertical bottom-to-top, never `-π/2`).
 */
export function readableTextAngleRad(angleRad: number): number {
  let a = ((angleRad + Math.PI) % TAU + TAU) % TAU - Math.PI;
  if (a > HALF_PI + ANG_TOL) {
    a -= Math.PI;
  } else if (a <= -HALF_PI + ANG_TOL) {
    a += Math.PI;
  }
  return cleanZero(a);
}

function malformed(detail?: string): never {
  throw new Error(
    detail
      ? `Unsupported or malformed entity: ${detail}`
      : 'Unsupported or malformed entity: đối tượng không hợp lệ hoặc thiếu trường cấu trúc.'
  );
}

function assertCheckedPoint(p: Point2D): Point2D {
  if (!isValidCoord(p.x) || !isValidCoord(p.y)) {
    throw new Error('Kết quả Transform vượt giới hạn tọa độ ±1.000.000 mm.');
  }
  return { x: cleanZero(p.x), y: cleanZero(p.y) };
}

function hasOpaque3DKeys(entity: Record<string, unknown>): boolean {
  return (
    ('normal' in entity && entity.normal !== undefined) ||
    ('extrusion' in entity && entity.extrusion !== undefined) ||
    ('bulges' in entity && entity.bulges !== undefined)
  );
}

/**
 * Strictly validates that `entity` is one of the 16 supported `AnyCadEntity` kinds
 * with all required structural geometry fields valid and within `±1,000,000 mm`.
 *
 * Throws `Error('Unsupported or malformed entity: ...')` on malformed payloads
 * (including legacy test cases that overwrite a `CIRCLE`'s `.type = 'TEXT'` without text fields).
 */
export function validateUniversalEntity(entity: AnyCadEntity): void {
  if (!entity || typeof entity !== 'object') {
    malformed('entity rỗng');
  }
  const rec = entity as unknown as Record<string, unknown>;
  if (hasOpaque3DKeys(rec)) {
    malformed('chứa trường 3D/opaque không hỗ trợ');
  }

  switch (entity.type) {
    case 'LINE': {
      const e = entity as LineEntity;
      if (!isValidPoint(e.start) || !isValidPoint(e.end) || dist(e.start, e.end) <= EPS) {
        malformed('LINE thiếu điểm đầu/cuối hoặc suy biến');
      }
      return;
    }

    case 'CIRCLE': {
      const e = entity as CircleEntity;
      if (
        !isValidPoint(e.center) ||
        typeof e.radius !== 'number' ||
        !Number.isFinite(e.radius) ||
        e.radius <= EPS ||
        e.radius > COORD_LIMIT
      ) {
        malformed('CIRCLE thiếu tâm hoặc bán kính không hợp lệ');
      }
      return;
    }

    case 'ARC': {
      const e = entity as ArcEntity;
      if (
        !isValidPoint(e.center) ||
        typeof e.radius !== 'number' ||
        !Number.isFinite(e.radius) ||
        e.radius <= EPS ||
        e.radius > COORD_LIMIT ||
        typeof e.startAngle !== 'number' ||
        !Number.isFinite(e.startAngle) ||
        typeof e.endAngle !== 'number' ||
        !Number.isFinite(e.endAngle)
      ) {
        malformed('ARC thiếu tâm/bán kính/góc hợp lệ');
      }
      const sweep = arcSweep(e);
      if (
        !Number.isFinite(sweep) ||
        sweep <= ANG_TOL ||
        dist(arcPoint(e, e.startAngle), arcPoint(e, e.endAngle)) <= EPS
      ) {
        malformed('ARC suy biến (góc quét bằng 0 hoặc kín)');
      }
      return;
    }

    case 'POLYLINE': {
      const e = entity as PolylineEntity;
      if (typeof e.closed !== 'boolean' || !Array.isArray(e.vertices)) {
        malformed('POLYLINE thiếu vertices/closed');
      }
      const verts = e.vertices;
      const hasBulge = verts.some((v) => v && typeof v.bulge === 'number' && Math.abs(v.bulge) > BULGE_EPS);
      const minVerts = e.closed && !hasBulge ? 3 : 2;
      if (verts.length < minVerts || !verts.every(isValidPolylineVertex)) {
        malformed('POLYLINE có số đỉnh hoặc tọa độ đỉnh không hợp lệ');
      }
      const segCount = e.closed ? verts.length : verts.length - 1;
      for (let i = 0; i < segCount; i++) {
        const a = verts[i];
        const b = verts[(i + 1) % verts.length];
        if (dist(a, b) <= EPS) {
          malformed('POLYLINE chứa đoạn suy biến ≤ 1e-7 mm');
        }
      }
      return;
    }

    case 'ELLIPSE': {
      const e = entity as EllipseCadEntity;
      if (
        !isValidPoint(e.center) ||
        !isValidPoint(e.majorAxis) ||
        typeof e.ratio !== 'number' ||
        !Number.isFinite(e.ratio) ||
        e.ratio <= 1e-6 ||
        e.ratio > 1 + 1e-9 ||
        typeof e.startParam !== 'number' ||
        !Number.isFinite(e.startParam) ||
        typeof e.endParam !== 'number' ||
        !Number.isFinite(e.endParam)
      ) {
        malformed('ELLIPSE thiếu center/majorAxis/ratio/param hợp lệ');
      }
      const a = Math.hypot(e.majorAxis.x, e.majorAxis.y);
      if (!Number.isFinite(a) || a <= EPS || a > COORD_LIMIT) {
        malformed('ELLIPSE có bán trục lớn suy biến hoặc vượt giới hạn');
      }
      if (ellipseSweep(e) <= ANG_TOL) {
        malformed('ELLIPSE có góc quét suy biến');
      }
      return;
    }

    case 'SPLINE': {
      const e = entity as SplineCadEntity;
      if (
        typeof e.degree !== 'number' ||
        !Number.isFinite(e.degree) ||
        e.degree < 1 ||
        typeof e.closed !== 'boolean' ||
        !Array.isArray(e.controlPoints) ||
        e.controlPoints.length < 2 ||
        !e.controlPoints.every(isValidPoint)
      ) {
        malformed('SPLINE thiếu controlPoints/degree/closed hợp lệ');
      }
      if (e.fitPoints !== undefined && (!Array.isArray(e.fitPoints) || !e.fitPoints.every(isValidPoint))) {
        malformed('SPLINE chứa fitPoints không hợp lệ');
      }
      return;
    }

    case 'XLINE':
    case 'RAY': {
      const e = entity as XLineCadEntity | RayCadEntity;
      if (!isValidPoint(e.origin) || !isValidPoint(e.direction)) {
        malformed(`${e.type} thiếu origin/direction hợp lệ`);
      }
      const len = Math.hypot(e.direction.x, e.direction.y);
      if (!Number.isFinite(len) || len <= EPS) {
        malformed(`${e.type} có vector hướng suy biến`);
      }
      return;
    }

    case 'TEXT': {
      const e = entity as TextCadEntity;
      if (
        !isValidPoint(e.position) ||
        typeof e.text !== 'string' ||
        typeof e.height !== 'number' ||
        !Number.isFinite(e.height) ||
        e.height <= EPS ||
        e.height > COORD_LIMIT ||
        typeof e.rotation !== 'number' ||
        !Number.isFinite(e.rotation)
      ) {
        malformed('TEXT thiếu position/text/height/rotation hợp lệ');
      }
      return;
    }

    case 'MTEXT': {
      const e = entity as MTextCadEntity;
      if (
        !isValidPoint(e.position) ||
        typeof e.text !== 'string' ||
        typeof e.height !== 'number' ||
        !Number.isFinite(e.height) ||
        e.height <= EPS ||
        e.height > COORD_LIMIT ||
        typeof e.width !== 'number' ||
        !Number.isFinite(e.width) ||
        e.width <= EPS ||
        e.width > COORD_LIMIT ||
        typeof e.rotation !== 'number' ||
        !Number.isFinite(e.rotation)
      ) {
        malformed('MTEXT thiếu position/text/height/width/rotation hợp lệ');
      }
      return;
    }

    case 'DIMENSION': {
      const e = entity as DimensionCadEntity;
      const validKinds = ['linear', 'aligned', 'angular', 'radius', 'diameter', 'ordinate'];
      if (
        !validKinds.includes(e.kind) ||
        !isValidPoint(e.defPoint1) ||
        !isValidPoint(e.textPosition)
      ) {
        malformed('DIMENSION thiếu kind/defPoint1/textPosition hợp lệ');
      }
      if (e.defPoint2 !== undefined && !isValidPoint(e.defPoint2)) {
        malformed('DIMENSION defPoint2 không hợp lệ');
      }
      if (e.defPoint3 !== undefined && !isValidPoint(e.defPoint3)) {
        malformed('DIMENSION defPoint3 không hợp lệ');
      }
      if (e.rotation !== undefined && (typeof e.rotation !== 'number' || !Number.isFinite(e.rotation))) {
        malformed('DIMENSION rotation không hợp lệ');
      }
      return;
    }

    case 'MLEADER': {
      const e = entity as MLeaderCadEntity;
      if (
        !Array.isArray(e.vertices) ||
        e.vertices.length < 2 ||
        !e.vertices.every(isValidPoint) ||
        !isValidPoint(e.textPosition) ||
        typeof e.text !== 'string' ||
        typeof e.height !== 'number' ||
        !Number.isFinite(e.height) ||
        e.height <= EPS ||
        e.height > COORD_LIMIT
      ) {
        malformed('MLEADER thiếu vertices/textPosition/text/height hợp lệ');
      }
      return;
    }

    case 'HATCH': {
      const e = entity as HatchCadEntity;
      if (
        typeof e.pattern !== 'string' ||
        typeof e.scale !== 'number' ||
        !Number.isFinite(e.scale) ||
        e.scale <= EPS ||
        typeof e.angle !== 'number' ||
        !Number.isFinite(e.angle) ||
        !Array.isArray(e.loops) ||
        e.loops.length < 1
      ) {
        malformed('HATCH thiếu pattern/scale/angle/loops hợp lệ');
      }
      for (const loop of e.loops) {
        if (
          !loop ||
          !Array.isArray(loop.vertices) ||
          loop.vertices.length < 2 ||
          !loop.vertices.every(isValidPolylineVertex)
        ) {
          malformed('HATCH loop chứa vertices không hợp lệ');
        }
      }
      return;
    }

    case 'INSERT': {
      const e = entity as InsertCadEntity;
      if (
        typeof e.blockName !== 'string' ||
        e.blockName.trim().length === 0 ||
        !isValidPoint(e.position) ||
        typeof e.scaleX !== 'number' ||
        !Number.isFinite(e.scaleX) ||
        Math.abs(e.scaleX) <= EPS ||
        Math.abs(e.scaleX) > COORD_LIMIT ||
        typeof e.scaleY !== 'number' ||
        !Number.isFinite(e.scaleY) ||
        Math.abs(e.scaleY) <= EPS ||
        Math.abs(e.scaleY) > COORD_LIMIT ||
        typeof e.rotation !== 'number' ||
        !Number.isFinite(e.rotation)
      ) {
        malformed('INSERT thiếu blockName/position/scale/rotation hợp lệ');
      }
      return;
    }

    case 'CENTERMARK': {
      const e = entity as CenterMarkCadEntity;
      if (
        !isValidPoint(e.center) ||
        typeof e.radius !== 'number' ||
        !Number.isFinite(e.radius) ||
        e.radius <= EPS ||
        e.radius > COORD_LIMIT
      ) {
        malformed('CENTERMARK thiếu center/radius hợp lệ');
      }
      return;
    }

    case 'CENTERLINE': {
      const e = entity as CenterLineCadEntity;
      if (!isValidPoint(e.start) || !isValidPoint(e.end) || dist(e.start, e.end) <= EPS) {
        malformed('CENTERLINE thiếu start/end hoặc suy biến');
      }
      return;
    }

    default:
      malformed(`loại đối tượng không được hỗ trợ (${String(rec.type)})`);
  }
}

// ============================================================================
// #29 F-REFERENCE-ALIGN-TRANSFORMS — Reference Scale/Rotate & 2-Point Align
// ============================================================================

/**
 * Solves exact uniform scale factor `k = L_new / L_ref` for `SCALE Reference (SC -> R)`.
 * Supports:
 * - Scalar form: `solveScaleReferenceFactor(refLength, newLength)`
 * - Point + scalar target form: `solveScaleReferenceFactor(basePt, refPt, newLength)`
 * - Point + target point form: `solveScaleReferenceFactor(basePt, refPt, newTargetPt)`
 * - 4-point form: `solveScaleReferenceFactor(refP1, refP2, newP1, newP2)`
 *
 * Rejects `L_ref <= 1e-7`, `L_new <= 1e-7`, or no-op `|k - 1| <= 1e-9`.
 */
export function solveScaleReferenceFactor(refLength: number, newLength: number): number;
export function solveScaleReferenceFactor(
  basePt: Point2D,
  refPt: Point2D,
  newLenOrPt: number | Point2D,
  maybeNewP2?: Point2D
): number;
export function solveScaleReferenceFactor(
  refLenOrP1: number | Point2D,
  refP2OrNewLen: number | Point2D,
  maybeNewLen?: number | Point2D,
  maybeNewP2?: Point2D
): number {
  let refLen: number;
  let newLen: number;

  if (typeof refLenOrP1 === 'number') {
    if (typeof refP2OrNewLen !== 'number') {
      throw new Error('SCALE Reference: chiều dài mới phải là số dương hữu hạn.');
    }
    refLen = refLenOrP1;
    newLen = refP2OrNewLen;
  } else {
    if (!isValidPoint(refLenOrP1) || !isValidPoint(refP2OrNewLen)) {
      throw new Error('SCALE Reference: các điểm đo chiều dài tham chiếu không hợp lệ.');
    }
    refLen = dist(refLenOrP1, refP2OrNewLen);

    if (typeof maybeNewLen === 'number') {
      newLen = maybeNewLen;
    } else if (isPointLike(maybeNewLen)) {
      if (!isValidPoint(maybeNewLen)) {
        throw new Error('SCALE Reference: điểm chiều dài đích không hợp lệ.');
      }
      if (maybeNewP2 !== undefined) {
        if (!isValidPoint(maybeNewP2)) {
          throw new Error('SCALE Reference: điểm thứ hai của chiều dài đích không hợp lệ.');
        }
        newLen = dist(maybeNewLen, maybeNewP2);
      } else {
        newLen = dist(refLenOrP1, maybeNewLen);
      }
    } else {
      throw new Error('SCALE Reference: thiếu chiều dài mới hoặc điểm đích.');
    }
  }

  if (!Number.isFinite(refLen) || refLen <= EPS) {
    throw new Error('SCALE Reference: chiều dài tham chiếu L_ref phải > 1e-7 mm.');
  }
  if (!Number.isFinite(newLen) || newLen <= EPS) {
    throw new Error('SCALE Reference: chiều dài mới L_new phải > 1e-7 mm.');
  }

  const k = newLen / refLen;
  if (!Number.isFinite(k) || k < 1e-6 || k > 1e6) {
    throw new Error('SCALE Reference: hệ số tỉ lệ k vượt ngoài phạm vi hợp lệ [1e-6, 1e6].');
  }
  if (Math.abs(k - 1) <= 1e-9) {
    throw new Error('SCALE Reference: chiều dài mới trùng chiều dài tham chiếu (hệ số k = 1, không thay đổi).');
  }

  return k;
}

/**
 * Solves exact signed rotation delta `Δθ = θ_new - θ_ref` in radians (normalized to `(-π, π]`)
 * for `ROTATE Reference (RO -> R)`.
 * Accepts either radian angles (or degree angles with `{ angleUnit: 'deg' }`) or picked points
 * measured from `basePt`. Rejects degenerate base-to-point vectors (`<= 1e-7 mm`) or zero net
 * rotation (`|Δθ| <= 1e-9 rad`).
 */
export function solveRotateReferenceDeltaRad(
  basePt: Point2D,
  refAngleOrPt: number | Point2D,
  newAngleOrPt: number | Point2D,
  options?: { angleUnit?: 'rad' | 'deg' }
): number {
  if (!isValidPoint(basePt)) {
    throw new Error('ROTATE Reference: điểm gốc xoay (base) không hợp lệ.');
  }
  const unitScale = options?.angleUnit === 'deg' ? Math.PI / 180 : 1;

  let refRad: number;
  if (typeof refAngleOrPt === 'number') {
    if (!Number.isFinite(refAngleOrPt)) {
      throw new Error('ROTATE Reference: góc tham chiếu phải là số hữu hạn.');
    }
    refRad = refAngleOrPt * unitScale;
  } else {
    if (!isValidPoint(refAngleOrPt) || dist(basePt, refAngleOrPt) <= EPS) {
      throw new Error('ROTATE Reference: điểm góc tham chiếu trùng tâm xoay (≤ 1e-7 mm) hoặc không hợp lệ.');
    }
    refRad = Math.atan2(refAngleOrPt.y - basePt.y, refAngleOrPt.x - basePt.x);
  }

  let newRad: number;
  if (typeof newAngleOrPt === 'number') {
    if (!Number.isFinite(newAngleOrPt)) {
      throw new Error('ROTATE Reference: góc đích phải là số hữu hạn.');
    }
    newRad = newAngleOrPt * unitScale;
  } else {
    if (!isValidPoint(newAngleOrPt) || dist(basePt, newAngleOrPt) <= EPS) {
      throw new Error('ROTATE Reference: điểm góc đích trùng tâm xoay (≤ 1e-7 mm) hoặc không hợp lệ.');
    }
    newRad = Math.atan2(newAngleOrPt.y - basePt.y, newAngleOrPt.x - basePt.x);
  }

  const delta = normalizeSignedAngle(newRad - refRad);
  if (Math.abs(delta) <= ANG_TOL) {
    throw new Error('ROTATE Reference: góc đích trùng góc tham chiếu (Δθ = 0, không xoay).');
  }
  return delta;
}

/**
 * Computes exact 2D rigid or similarity alignment transform `P' = d1 + k * R(Δθ) * (P - s1)`
 * for `ALIGN (AL)` mapping `s1 -> d1` and vector `s1->s2` onto `d1->d2`.
 */
export function computeAlign2DTransform(
  s1: Point2D,
  d1: Point2D,
  s2: Point2D,
  d2: Point2D,
  scaleToFit: boolean
): Align2DTransform {
  if (!isValidPoint(s1) || !isValidPoint(d1) || !isValidPoint(s2) || !isValidPoint(d2)) {
    throw new Error('ALIGN: tất cả 4 điểm (S1, D1, S2, D2) phải hữu hạn trong ±1.000.000 mm.');
  }
  const srcLen = dist(s1, s2);
  const dstLen = dist(d1, d2);
  if (srcLen <= EPS) {
    throw new Error('ALIGN: hai điểm nguồn S1 và S2 phải cách nhau > 1e-7 mm.');
  }
  if (dstLen <= EPS) {
    throw new Error('ALIGN: hai điểm đích D1 và D2 phải cách nhau > 1e-7 mm.');
  }

  const srcAngle = Math.atan2(s2.y - s1.y, s2.x - s1.x);
  const dstAngle = Math.atan2(d2.y - d1.y, d2.x - d1.x);
  const rotationRad = normalizeSignedAngle(dstAngle - srcAngle);
  const scale = scaleToFit ? dstLen / srcLen : 1;

  if (!Number.isFinite(scale) || scale < 1e-6 || scale > 1e6) {
    throw new Error('ALIGN: hệ số scale vượt ngoài phạm vi hợp lệ [1e-6, 1e6].');
  }

  const dx = cleanZero(d1.x - s1.x);
  const dy = cleanZero(d1.y - s1.y);
  const noOp =
    Math.hypot(dx, dy) <= 1e-9 &&
    Math.abs(rotationRad) <= ANG_TOL &&
    Math.abs(scale - 1) <= 1e-12;

  return {
    source1: { x: s1.x, y: s1.y },
    dest1: { x: d1.x, y: d1.y },
    source2: { x: s2.x, y: s2.y },
    dest2: { x: d2.x, y: d2.y },
    translation: { x: dx, y: dy },
    rotationRad,
    rotationDeg: cleanZero((rotationRad * 180) / Math.PI),
    scale,
    scaleToFit,
    noOp,
  };
}

// ============================================================================
// #30 F-CROSS-ENTITY-MIRRTEXT — Core 16-Entity Transform Kernel
// ============================================================================

interface AffineKernel {
  mapPoint: (p: Point2D) => Point2D;
  mapVector: (v: Point2D) => Point2D;
  scale: number;
  rotationDelta: number;
  isMirror: boolean;
  axisAngle: number;
  mirrtext: 0 | 1;
}

function flipTextHAlign(
  align: TextCadEntity['hAlign']
): TextCadEntity['hAlign'] {
  if (align === 'left') return 'right';
  if (align === 'right') return 'left';
  return align;
}

function flipMTextAttachmentHorizontal(
  att: MTextCadEntity['attachment']
): MTextCadEntity['attachment'] {
  if (att === undefined) return 3; // default 1 (top-left) -> 3 (top-right)
  const row = Math.floor((att - 1) / 3);
  const col = (att - 1) % 3;
  const mirroredCol = 2 - col;
  return (row * 3 + mirroredCol + 1) as MTextCadEntity['attachment'];
}

function mapPolylineVertices(
  verts: readonly PolylineVertex[],
  kernel: AffineKernel
): PolylineVertex[] {
  return verts.map((v) => {
    const mapped = assertCheckedPoint(kernel.mapPoint(v));
    if (v.bulge !== undefined && Number.isFinite(v.bulge) && Math.abs(v.bulge) > BULGE_EPS) {
      return {
        x: mapped.x,
        y: mapped.y,
        bulge: cleanZero(kernel.isMirror ? -v.bulge : v.bulge),
      };
    }
    return v.bulge !== undefined ? { x: mapped.x, y: mapped.y, bulge: 0 } : mapped;
  });
}

function applyKernelToEntity<T extends AnyCadEntity>(entity: T, kernel: AffineKernel): T {
  validateUniversalEntity(entity);

  let result: AnyCadEntity;

  switch (entity.type) {
    case 'LINE': {
      result = {
        ...entity,
        start: assertCheckedPoint(kernel.mapPoint(entity.start)),
        end: assertCheckedPoint(kernel.mapPoint(entity.end)),
      };
      break;
    }

    case 'CIRCLE': {
      result = {
        ...entity,
        center: assertCheckedPoint(kernel.mapPoint(entity.center)),
        radius: entity.radius * kernel.scale,
      };
      break;
    }

    case 'ARC': {
      const center = assertCheckedPoint(kernel.mapPoint(entity.center));
      const radius = entity.radius * kernel.scale;
      let startAngle = entity.startAngle;
      let endAngle = entity.endAngle;
      if (kernel.isMirror) {
        // Reflection reverses arc direction; swap reflected endpoints to keep CCW ArcEntity orientation.
        startAngle = cleanZero(normalizeAngle(2 * kernel.axisAngle - entity.endAngle));
        endAngle = cleanZero(normalizeAngle(2 * kernel.axisAngle - entity.startAngle));
      } else if (Math.abs(kernel.rotationDelta) > 0) {
        startAngle = cleanZero(normalizeAngle(entity.startAngle + kernel.rotationDelta));
        endAngle = cleanZero(normalizeAngle(entity.endAngle + kernel.rotationDelta));
      }
      result = {
        ...entity,
        center,
        radius,
        startAngle,
        endAngle,
      };
      break;
    }

    case 'POLYLINE': {
      result = {
        ...entity,
        vertices: mapPolylineVertices(entity.vertices, kernel),
      };
      break;
    }

    case 'ELLIPSE': {
      const center = assertCheckedPoint(kernel.mapPoint(entity.center));
      const majorAxis = assertCheckedPoint(kernel.mapVector(entity.majorAxis));
      let startParam = entity.startParam;
      let endParam = entity.endParam;

      if (kernel.isMirror) {
        // Under reflection M' = Ref(M), Ref(rot90CCW(M)) = -rot90CCW(M'),
        // so Ref(P(t)) = P'(-t). Remap arc span [-endParam, -startParam] to CCW [start', start'+sweep].
        if (isFullEllipse(entity)) {
          startParam = 0;
          endParam = TAU;
        } else {
          const sweep = ellipseSweep(entity);
          startParam = cleanZero(normalizeAngle(-entity.endParam));
          endParam = cleanZero(startParam + sweep);
        }
      }

      result = {
        ...entity,
        center,
        majorAxis,
        startParam,
        endParam,
      };
      break;
    }

    case 'SPLINE': {
      const controlPoints = entity.controlPoints.map((p) => assertCheckedPoint(kernel.mapPoint(p)));
      const fitPoints = entity.fitPoints
        ? entity.fitPoints.map((p) => assertCheckedPoint(kernel.mapPoint(p)))
        : undefined;
      result = {
        ...entity,
        controlPoints,
        ...(fitPoints !== undefined ? { fitPoints } : {}),
        ...(entity.knots ? { knots: [...entity.knots] } : {}),
        ...(entity.weights ? { weights: [...entity.weights] } : {}),
      };
      break;
    }

    case 'XLINE':
    case 'RAY': {
      const origin = assertCheckedPoint(kernel.mapPoint(entity.origin));
      const rawDir = kernel.mapVector(entity.direction);
      const len = Math.hypot(rawDir.x, rawDir.y);
      if (!Number.isFinite(len) || len <= EPS) {
        throw new Error(`${entity.type}: vector hướng suy biến sau Transform.`);
      }
      result = {
        ...entity,
        origin,
        direction: { x: cleanZero(rawDir.x / len), y: cleanZero(rawDir.y / len) },
      };
      break;
    }

    case 'TEXT': {
      const position = assertCheckedPoint(kernel.mapPoint(entity.position));
      const height = entity.height * kernel.scale;
      let rotation = entity.rotation;
      let hAlign = entity.hAlign;

      if (kernel.isMirror) {
        const literalMirrored = 2 * kernel.axisAngle - entity.rotation;
        if (kernel.mirrtext === 1) {
          rotation = cleanZero(normalizeAngle(literalMirrored));
        } else {
          // MIRRTEXT = 0: keep text upright and readable left-to-right in (-π/2, π/2].
          const readable = readableTextAngleRad(literalMirrored);
          const flipped180 = Math.cos(readable - literalMirrored) < 0;
          rotation = readable;
          if (flipped180) {
            hAlign = flipTextHAlign(entity.hAlign ?? 'left');
          }
        }
      } else if (Math.abs(kernel.rotationDelta) > 0) {
        rotation = cleanZero(normalizeAngle(entity.rotation + kernel.rotationDelta));
      }

      result = {
        ...entity,
        position,
        height,
        rotation,
        ...(hAlign !== undefined ? { hAlign } : {}),
      };
      break;
    }

    case 'MTEXT': {
      const position = assertCheckedPoint(kernel.mapPoint(entity.position));
      const height = entity.height * kernel.scale;
      const width = entity.width * kernel.scale;
      let rotation = entity.rotation;
      let attachment = entity.attachment;

      if (kernel.isMirror) {
        const literalMirrored = 2 * kernel.axisAngle - entity.rotation;
        if (kernel.mirrtext === 1) {
          rotation = cleanZero(normalizeAngle(literalMirrored));
        } else {
          const readable = readableTextAngleRad(literalMirrored);
          const flipped180 = Math.cos(readable - literalMirrored) < 0;
          rotation = readable;
          if (flipped180) {
            attachment = flipMTextAttachmentHorizontal(entity.attachment);
          }
        }
      } else if (Math.abs(kernel.rotationDelta) > 0) {
        rotation = cleanZero(normalizeAngle(entity.rotation + kernel.rotationDelta));
      }

      result = {
        ...entity,
        position,
        height,
        width,
        rotation,
        ...(attachment !== undefined ? { attachment } : {}),
      };
      break;
    }

    case 'DIMENSION': {
      const defPoint1 = assertCheckedPoint(kernel.mapPoint(entity.defPoint1));
      const defPoint2 = entity.defPoint2
        ? assertCheckedPoint(kernel.mapPoint(entity.defPoint2))
        : undefined;
      const defPoint3 = entity.defPoint3
        ? assertCheckedPoint(kernel.mapPoint(entity.defPoint3))
        : undefined;
      const textPosition = assertCheckedPoint(kernel.mapPoint(entity.textPosition));

      let rotation = entity.rotation;
      if (rotation !== undefined && Number.isFinite(rotation)) {
        if (kernel.isMirror) {
          const literal = 2 * kernel.axisAngle - rotation;
          rotation =
            kernel.mirrtext === 1
              ? cleanZero(normalizeAngle(literal))
              : readableTextAngleRad(literal);
        } else if (Math.abs(kernel.rotationDelta) > 0) {
          rotation = cleanZero(normalizeAngle(rotation + kernel.rotationDelta));
        }
      }

      const nextDim: DimensionCadEntity = {
        ...entity,
        defPoint1,
        ...(defPoint2 !== undefined ? { defPoint2 } : {}),
        ...(defPoint3 !== undefined ? { defPoint3 } : {}),
        textPosition,
        ...(rotation !== undefined ? { rotation } : {}),
      };

      const geom = computeDimensionGeometry(nextDim);
      result = {
        ...nextDim,
        measurement: geom.measurement,
      };
      break;
    }

    case 'MLEADER': {
      const height = entity.height * kernel.scale;
      const arrowSize =
        entity.arrowSize !== undefined ? entity.arrowSize * kernel.scale : undefined;

      if (kernel.isMirror && kernel.mirrtext === 0) {
        // Reflect arrow tip & elbow/landing vertices, then rebuild horizontal readable shoulder.
        const arrowTip = assertCheckedPoint(kernel.mapPoint(entity.vertices[0]));
        const landingPoint = assertCheckedPoint(kernel.mapPoint(entity.vertices[1]));
        const origLandingLen =
          entity.vertices.length >= 3
            ? Math.max(EPS, dist(entity.vertices[1], entity.vertices[2])) * kernel.scale
            : Math.max(height * 2.5, (arrowSize ?? height) * 2);
        const dir: 1 | -1 = landingPoint.x >= arrowTip.x ? 1 : -1;
        const shelfEnd = assertCheckedPoint({
          x: landingPoint.x + dir * origLandingLen,
          y: landingPoint.y,
        });
        const textPosition = assertCheckedPoint({
          x: shelfEnd.x + dir * (height * 0.4),
          y: shelfEnd.y,
        });
        result = {
          ...entity,
          vertices: [arrowTip, landingPoint, shelfEnd],
          textPosition,
          height,
          ...(arrowSize !== undefined ? { arrowSize } : {}),
        };
      } else {
        const vertices = entity.vertices.map((p) => assertCheckedPoint(kernel.mapPoint(p)));
        const textPosition = assertCheckedPoint(kernel.mapPoint(entity.textPosition));
        result = {
          ...entity,
          vertices,
          textPosition,
          height,
          ...(arrowSize !== undefined ? { arrowSize } : {}),
        };
      }
      break;
    }

    case 'HATCH': {
      const loops: HatchLoop[] = entity.loops.map((loop) => ({
        closed: loop.closed,
        vertices: mapPolylineVertices(loop.vertices, kernel),
      }));
      const scale = entity.scale * kernel.scale;
      let angle = entity.angle;
      if (kernel.isMirror) {
        // Hatch strokes run along totalAngle = π/4 + hatch.angle; reflect totalAngle across axisAngle.
        angle = cleanZero(normalizeAngle(2 * kernel.axisAngle - HALF_PI - entity.angle));
      } else if (Math.abs(kernel.rotationDelta) > 0) {
        angle = cleanZero(normalizeAngle(entity.angle + kernel.rotationDelta));
      }
      result = {
        ...entity,
        loops,
        scale,
        angle,
      };
      break;
    }

    case 'INSERT': {
      const position = assertCheckedPoint(kernel.mapPoint(entity.position));
      let scaleX = entity.scaleX * kernel.scale;
      let scaleY = entity.scaleY * kernel.scale;
      let rotation = entity.rotation;

      if (kernel.isMirror) {
        // Exact matrix identity: Ref(α) * R(θ) * diag(sx, sy) = R(2α - θ) * diag(sx, -sy).
        rotation = cleanZero(normalizeAngle(2 * kernel.axisAngle - entity.rotation));
        scaleY = cleanZero(-scaleY);
      } else if (Math.abs(kernel.rotationDelta) > 0) {
        rotation = cleanZero(normalizeAngle(entity.rotation + kernel.rotationDelta));
      }

      result = {
        ...entity,
        position,
        scaleX: cleanZero(scaleX),
        scaleY: cleanZero(scaleY),
        rotation,
        ...(entity.attributes ? { attributes: { ...entity.attributes } } : {}),
      };
      break;
    }

    case 'CENTERMARK': {
      const center = assertCheckedPoint(kernel.mapPoint(entity.center));
      result = {
        ...entity,
        center,
        radius: entity.radius * kernel.scale,
        ...(entity.crossSize !== undefined ? { crossSize: entity.crossSize * kernel.scale } : {}),
        ...(entity.extension !== undefined ? { extension: entity.extension * kernel.scale } : {}),
      };
      break;
    }

    case 'CENTERLINE': {
      result = {
        ...entity,
        start: assertCheckedPoint(kernel.mapPoint(entity.start)),
        end: assertCheckedPoint(kernel.mapPoint(entity.end)),
        ...(entity.extension !== undefined ? { extension: entity.extension * kernel.scale } : {}),
        ...(entity.sourceEntityIds
          ? { sourceEntityIds: [entity.sourceEntityIds[0], entity.sourceEntityIds[1]] }
          : {}),
      };
      break;
    }
  }

  validateUniversalEntity(result);
  return result as T;
}

// ============================================================================
// Single-Entity Transform Exports
// ============================================================================

export function translateAnyEntity<T extends AnyCadEntity>(entity: T, dx: number, dy: number): T {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
    throw new Error('MOVE: vector dịch chuyển (dx, dy) phải hữu hạn.');
  }
  return applyKernelToEntity(entity, {
    mapPoint: (p) => ({ x: p.x + dx, y: p.y + dy }),
    mapVector: (v) => ({ x: v.x, y: v.y }),
    scale: 1,
    rotationDelta: 0,
    isMirror: false,
    axisAngle: 0,
    mirrtext: 0,
  });
}

export function rotateAnyEntity<T extends AnyCadEntity>(
  entity: T,
  base: Point2D,
  angleRad: number
): T {
  if (!isValidPoint(base)) {
    throw new Error('ROTATE: điểm gốc xoay (base) phải hữu hạn trong ±1.000.000 mm.');
  }
  if (!Number.isFinite(angleRad)) {
    throw new Error('ROTATE: góc xoay phải là số hữu hạn.');
  }
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return applyKernelToEntity(entity, {
    mapPoint: (p) => {
      const rx = p.x - base.x;
      const ry = p.y - base.y;
      return {
        x: base.x + rx * cos - ry * sin,
        y: base.y + rx * sin + ry * cos,
      };
    },
    mapVector: (v) => ({
      x: v.x * cos - v.y * sin,
      y: v.x * sin + v.y * cos,
    }),
    scale: 1,
    rotationDelta: angleRad,
    isMirror: false,
    axisAngle: 0,
    mirrtext: 0,
  });
}

export function scaleAnyEntity<T extends AnyCadEntity>(
  entity: T,
  base: Point2D,
  factor: number
): T {
  if (!isValidPoint(base)) {
    throw new Error('SCALE: điểm gốc (base) phải hữu hạn trong ±1.000.000 mm.');
  }
  if (!Number.isFinite(factor) || factor < 1e-6 || factor > 1e6) {
    throw new Error('SCALE: hệ số tỉ lệ phải hữu hạn và thuộc [1e-6, 1e6].');
  }
  return applyKernelToEntity(entity, {
    mapPoint: (p) => ({
      x: base.x + factor * (p.x - base.x),
      y: base.y + factor * (p.y - base.y),
    }),
    mapVector: (v) => ({ x: v.x * factor, y: v.y * factor }),
    scale: factor,
    rotationDelta: 0,
    isMirror: false,
    axisAngle: 0,
    mirrtext: 0,
  });
}

export function mirrorAnyEntity<T extends AnyCadEntity>(
  entity: T,
  axisP1: Point2D,
  axisP2: Point2D,
  options?: MirrorEntityOptions
): T {
  if (!isValidPoint(axisP1) || !isValidPoint(axisP2) || dist(axisP1, axisP2) <= EPS) {
    throw new Error('MIRROR: hai điểm xác định trục đối xứng phải hợp lệ và cách nhau > 1e-7 mm.');
  }
  const len = dist(axisP1, axisP2);
  const ux = (axisP2.x - axisP1.x) / len;
  const uy = (axisP2.y - axisP1.y) / len;
  const m00 = 2 * ux * ux - 1;
  const m01 = 2 * ux * uy;
  const m11 = 2 * uy * uy - 1;
  const axisAngle = Math.atan2(uy, ux);
  const mirrtext: 0 | 1 = options?.mirrtext === 1 ? 1 : 0;

  return applyKernelToEntity(entity, {
    mapPoint: (p) => {
      const rx = p.x - axisP1.x;
      const ry = p.y - axisP1.y;
      return {
        x: axisP1.x + m00 * rx + m01 * ry,
        y: axisP1.y + m01 * rx + m11 * ry,
      };
    },
    mapVector: (v) => ({
      x: m00 * v.x + m01 * v.y,
      y: m01 * v.x + m11 * v.y,
    }),
    scale: 1,
    rotationDelta: 0,
    isMirror: true,
    axisAngle,
    mirrtext,
  });
}

/**
 * Applies a pre-computed `Align2DTransform` to a batch of entities atomically.
 * When `options?.copy === true`, clones are emitted with fresh `crypto.randomUUID()` IDs.
 */
export function applyAlignToEntities<T extends AnyCadEntity>(
  entities: readonly T[],
  transform: Align2DTransform,
  options?: ApplyAlignOptions
): T[] {
  if (!Array.isArray(entities) || entities.length === 0) {
    throw new Error('ALIGN: cần ít nhất một đối tượng để căn chỉnh.');
  }
  entities.forEach(validateUniversalEntity);

  const cos = Math.cos(transform.rotationRad);
  const sin = Math.sin(transform.rotationRad);
  const k = transform.scale;
  const s1 = transform.source1;
  const d1 = transform.dest1;

  const kernel: AffineKernel = {
    mapPoint: (p) => {
      const rx = p.x - s1.x;
      const ry = p.y - s1.y;
      return {
        x: d1.x + k * (rx * cos - ry * sin),
        y: d1.y + k * (rx * sin + ry * cos),
      };
    },
    mapVector: (v) => ({
      x: k * (v.x * cos - v.y * sin),
      y: k * (v.x * sin + v.y * cos),
    }),
    scale: k,
    rotationDelta: transform.rotationRad,
    isMirror: false,
    axisAngle: 0,
    mirrtext: 0,
  };

  return entities.map((e) => {
    const aligned = applyKernelToEntity(e, kernel);
    return options?.copy ? ({ ...aligned, id: crypto.randomUUID() } as T) : aligned;
  });
}

/**
 * Atomic batch transform dispatcher supporting `move`/`translate`, `rotate`, `scale`,
 * `mirror` (with `mirrtext: 0 | 1`), and `align` across all 16 `AnyCadEntity` kinds.
 *
 * - Never mutates source entities.
 * - Rejects entire batch if ANY entity is malformed/unsupported or overflows bounds.
 * - When `request.copy === true`, allocates fresh `crypto.randomUUID()` IDs on results.
 */
export function transformAnyEntities<T extends AnyCadEntity>(
  entities: readonly T[],
  request: UniversalTransformRequest
): UniversalTransformResult<T> {
  if (!Array.isArray(entities) || entities.length === 0) {
    throw new Error('Transform: chọn ít nhất một đối tượng.');
  }
  entities.forEach(validateUniversalEntity);

  const assignCopyId = (list: T[], copy?: boolean): T[] =>
    copy ? list.map((e) => ({ ...e, id: crypto.randomUUID() } as T)) : list;

  if (request.tool === 'move' || request.tool === 'translate') {
    let dx = request.dx;
    let dy = request.dy;
    if (dx === undefined || dy === undefined) {
      if (!isValidPoint(request.base) || !isValidPoint(request.target)) {
        throw new Error('MOVE: cần nhập (dx, dy) hoặc cặp điểm (base, target) hợp lệ.');
      }
      dx = request.target.x - request.base.x;
      dy = request.target.y - request.base.y;
    }
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
      throw new Error('MOVE: vector dịch chuyển phải hữu hạn.');
    }
    if (Math.hypot(dx, dy) <= 1e-9) {
      return { entities: [...entities], noOp: true };
    }
    const moved = entities.map((e) => translateAnyEntity(e, dx!, dy!));
    return { entities: assignCopyId(moved, request.copy), noOp: false };
  }

  if (request.tool === 'rotate') {
    if (!isValidPoint(request.base)) {
      throw new Error('ROTATE: điểm gốc xoay (base) không hợp lệ.');
    }
    let angleRad: number;
    if (request.angleRad !== undefined) {
      if (!Number.isFinite(request.angleRad)) {
        throw new Error('ROTATE: góc xoay (rad) phải hữu hạn.');
      }
      const modDeg = ((request.angleRad * 180) / Math.PI) % 360;
      if (Math.min(Math.abs(modDeg), 360 - Math.abs(modDeg)) <= 1e-10) {
        return { entities: [...entities], noOp: true };
      }
      angleRad = request.angleRad;
    } else {
      const deg = request.valueDeg ?? request.value;
      if (deg === undefined || !Number.isFinite(deg) || Math.abs(deg) > 36000) {
        throw new Error('ROTATE: góc xoay (độ) phải hữu hạn trong [-36000°, 36000°].');
      }
      const modDeg = deg % 360;
      if (Math.min(Math.abs(modDeg), 360 - Math.abs(modDeg)) <= 1e-10) {
        return { entities: [...entities], noOp: true };
      }
      angleRad = (modDeg * Math.PI) / 180;
    }
    const rotated = entities.map((e) => rotateAnyEntity(e, request.base, angleRad));
    return { entities: assignCopyId(rotated, request.copy), noOp: false };
  }

  if (request.tool === 'scale') {
    if (!isValidPoint(request.base)) {
      throw new Error('SCALE: điểm gốc (base) không hợp lệ.');
    }
    const factor = request.factor ?? request.value;
    if (factor === undefined || !Number.isFinite(factor) || factor < 1e-6 || factor > 1e6) {
      throw new Error('SCALE: hệ số tỉ lệ phải hữu hạn trong [1e-6, 1e6].');
    }
    if (Math.abs(factor - 1) <= 1e-12) {
      return { entities: [...entities], noOp: true };
    }
    const scaled = entities.map((e) => scaleAnyEntity(e, request.base, factor));
    return { entities: assignCopyId(scaled, request.copy), noOp: false };
  }

  if (request.tool === 'mirror') {
    const mirrored = entities.map((e) =>
      mirrorAnyEntity(e, request.base, request.axisEnd, { mirrtext: request.mirrtext })
    );
    return { entities: assignCopyId(mirrored, request.copy), noOp: false };
  }

  if (request.tool === 'align') {
    const transform = computeAlign2DTransform(
      request.source1,
      request.dest1,
      request.source2,
      request.dest2,
      request.scaleToFit
    );
    if (transform.noOp) {
      return { entities: [...entities], noOp: true };
    }
    const aligned = applyAlignToEntities(entities, transform, { copy: request.copy });
    return { entities: aligned, noOp: false };
  }

  throw new Error('Transform: công cụ không được hỗ trợ.');
}

// ============================================================================
// Safe Preview Formatter for All 16 Entity Kinds (`TransformPanel.tsx`)
// ============================================================================

/**
 * Formats a concise human-readable preview summary for any of the 16 `AnyCadEntity` kinds.
 * Preserves the exact legacy format for `LINE`, `POLYLINE`, `CIRCLE`, and `ARC`.
 */
export function formatEntityPreviewSummary(entity: AnyCadEntity): string {
  switch (entity.type) {
    case 'LINE':
      return `${entity.start.x.toFixed(3)},${entity.start.y.toFixed(3)} → ${entity.end.x.toFixed(3)},${entity.end.y.toFixed(3)}`;
    case 'POLYLINE':
      return `${entity.vertices.length} vertices · ${entity.closed ? 'closed' : 'open'}`;
    case 'CIRCLE':
    case 'ARC':
      return `${entity.center.x.toFixed(3)},${entity.center.y.toFixed(3)} · R ${entity.radius.toFixed(3)}`;
    case 'ELLIPSE': {
      const a = Math.hypot(entity.majorAxis.x, entity.majorAxis.y);
      const b = a * entity.ratio;
      return `${entity.center.x.toFixed(3)},${entity.center.y.toFixed(3)} · a ${a.toFixed(3)} / b ${b.toFixed(3)}`;
    }
    case 'SPLINE':
      return `${entity.controlPoints.length} CVs · deg ${entity.degree} · ${entity.closed ? 'closed' : 'open'}`;
    case 'XLINE':
    case 'RAY':
      return `${entity.origin.x.toFixed(3)},${entity.origin.y.toFixed(3)} · dir (${entity.direction.x.toFixed(3)},${entity.direction.y.toFixed(3)})`;
    case 'TEXT':
    case 'MTEXT': {
      const deg = ((entity.rotation * 180) / Math.PI).toFixed(1);
      const preview = entity.text.length > 20 ? `${entity.text.slice(0, 20)}…` : entity.text;
      return `${entity.position.x.toFixed(3)},${entity.position.y.toFixed(3)} · H ${entity.height.toFixed(2)} · ${deg}° · "${preview}"`;
    }
    case 'DIMENSION': {
      const val = entity.measurement !== undefined ? entity.measurement.toFixed(2) : '?';
      return `${entity.kind} · ${entity.textPosition.x.toFixed(3)},${entity.textPosition.y.toFixed(3)} · ${val}`;
    }
    case 'MLEADER': {
      const tip = entity.vertices[0];
      return tip
        ? `${tip.x.toFixed(3)},${tip.y.toFixed(3)} → ${entity.textPosition.x.toFixed(3)},${entity.textPosition.y.toFixed(3)}`
        : `${entity.textPosition.x.toFixed(3)},${entity.textPosition.y.toFixed(3)}`;
    }
    case 'HATCH':
      return `${entity.pattern} · ${entity.loops.length} loop(s) · scale ${entity.scale.toFixed(2)}`;
    case 'INSERT': {
      const deg = ((entity.rotation * 180) / Math.PI).toFixed(1);
      return `${entity.blockName} @ ${entity.position.x.toFixed(3)},${entity.position.y.toFixed(3)} · ${deg}°`;
    }
    case 'CENTERMARK':
      return `${entity.center.x.toFixed(3)},${entity.center.y.toFixed(3)} · R ${entity.radius.toFixed(3)}`;
    case 'CENTERLINE':
      return `${entity.start.x.toFixed(3)},${entity.start.y.toFixed(3)} → ${entity.end.x.toFixed(3)},${entity.end.y.toFixed(3)}`;
  }
}
