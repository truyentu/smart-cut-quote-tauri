/**
 * Named Block Definitions, Scaled/Rotated Block References (INSERT) & Explode Engine
 * Contract #25: F-BLOCK-INSERT-EXPLODE (CAD-ANNOTATE-BLOCKS-PLOT-B01)
 *
 * Clean-room TypeScript implementation with explicit tolerances:
 * - EPS = 1e-7 mm
 * - COORD_LIMIT = 1e6 mm (±1,000,000 mm)
 * - MIN_SCALE = 1e-4
 * - MAX_NESTING_DEPTH = 8
 *
 * Implements AutoCAD Layer `0` and `ByBlock` inheritance rules cleanly across
 * uniform, non-uniform, mirrored, rotated, and nested INSERT references.
 */

import type {
  ArcEntity,
  BoundingBox,
  CircleEntity,
  LineEntity,
  Point2D,
  PolylineEntity,
  PolylineVertex,
} from '../../lib/dxf-editor/types';
import {
  ANG_TOL,
  BULGE_EPS,
  GEOM_EPS,
  bulgeToArc,
  normalizeAngle,
  sampleBulgedPolyline,
} from './bulgeGeometry';
import type {
  AnyCadEntity,
  BlockDefinition,
  CenterLineCadEntity,
  CenterMarkCadEntity,
  CncIntent,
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
import { arcPoint, arcSweep } from './curveGeometry';
import {
  ELLIPSE_MIN_RATIO,
  ellipseBoundingBox,
  ellipseMinorAxis,
  ellipseSweep,
  isFullEllipse,
  splineBoundingBox,
} from './ellipseSplineGeometry';

export const BLOCK_EPS = GEOM_EPS; // 1e-7 mm
export const BLOCK_COORD_LIMIT = 1e6; // ±1,000,000 mm
export const BLOCK_MIN_SCALE = 1e-4;
export const BLOCK_MAX_NESTING_DEPTH = 8;
export const BLOCK_NAME_REGEX = /^[A-Za-z0-9_-]{1,64}$/;

const EPS = BLOCK_EPS;
const COORD_LIMIT = BLOCK_COORD_LIMIT;
const TAU = 2 * Math.PI;

export type BlockDefineMode = 'convert' | 'retain' | 'delete';

export interface DefineBlockParams {
  name: string;
  basePoint: Point2D;
  sourceEntities: readonly AnyCadEntity[];
  mode: BlockDefineMode;
  existingBlocks: ReadonlyMap<string, BlockDefinition>;
  insertLayer: string;
  insertColor: string;
  insertLineType?: string;
  insertLineWeight?: string;
  description?: string;
  insertId?: string;
}

export interface DefineBlockResult {
  block: BlockDefinition;
  nextBlocks: Map<string, BlockDefinition>;
  removedSourceIds: string[];
  createdInsert: InsertCadEntity | null;
}

export interface CreateBlockInsertParams {
  id?: string;
  blockName: string;
  position: Point2D;
  scaleX: number;
  scaleY?: number;
  rotationDeg: number;
  existingBlocks: ReadonlyMap<string, BlockDefinition>;
  layer: string;
  color: string;
  lineType?: string;
  lineWeight?: string;
  visible?: boolean;
  locked?: boolean;
  cncIntent?: CncIntent;
  attributes?: Record<string, string>;
}

interface Affine2D {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

interface InheritedStyle {
  layer: string;
  color: string;
  lineType?: string;
  lineWeight?: string;
  visible: boolean;
  locked: boolean;
}

type EntityWithOptionalStyle = AnyCadEntity & {
  lineType?: string;
  lineWeight?: string;
  cncIntent?: CncIntent;
};

// ============================================================================
// Validation & Lookup Helpers
// ============================================================================

function cleanZero(v: number): number {
  return Math.abs(v) < 1e-15 ? 0 : v;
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

function assertBoundedCoord(v: number, label: string): number {
  if (!Number.isFinite(v) || Math.abs(v) > COORD_LIMIT) {
    throw new Error(`${label} vượt giới hạn tọa độ ±1.000.000 mm.`);
  }
  return cleanZero(v);
}

/**
 * Case-insensitive lookup for a BlockDefinition by name.
 */
export function findBlockByName(
  blocks: ReadonlyMap<string, BlockDefinition>,
  name: string
): BlockDefinition | undefined {
  const trimmed = name.trim();
  if (!trimmed) return undefined;
  const direct = blocks.get(trimmed);
  if (direct) return direct;
  const targetLower = trimmed.toLowerCase();
  for (const def of blocks.values()) {
    if (def.name.toLowerCase() === targetLower) {
      return def;
    }
  }
  return undefined;
}

/**
 * Validate a proposed block name against `[A-Za-z0-9_-]{1,64}` and case-insensitive uniqueness.
 */
export function validateBlockName(
  name: string,
  existingBlocks: ReadonlyMap<string, BlockDefinition>
): string {
  const trimmed = name.trim();
  if (!BLOCK_NAME_REGEX.test(trimmed)) {
    throw new Error(
      'Tên Block không hợp lệ. Cần 1–64 ký tự chỉ gồm chữ cái, chữ số, gạch dưới (_) hoặc gạch ngang (-).'
    );
  }
  if (findBlockByName(existingBlocks, trimmed)) {
    throw new Error(`Tên Block "${trimmed}" đã tồn tại (không phân biệt hoa thường).`);
  }
  return trimmed;
}

/**
 * Check if inserting `candidateBlockName` inside `targetBlockName` would form a cycle.
 */
function createsCycle(
  targetBlockLower: string,
  candidateBlockName: string,
  existingBlocks: ReadonlyMap<string, BlockDefinition>,
  visited = new Set<string>()
): boolean {
  const candLower = candidateBlockName.trim().toLowerCase();
  if (!candLower) return false;
  if (candLower === targetBlockLower) return true;
  if (visited.has(candLower)) return false;
  visited.add(candLower);

  const def = findBlockByName(existingBlocks, candidateBlockName);
  if (!def) return false;
  for (const child of def.entities) {
    if (child.type === 'INSERT') {
      if (createsCycle(targetBlockLower, child.blockName, existingBlocks, visited)) {
        return true;
      }
    }
  }
  return false;
}

// ============================================================================
// 2D Affine Transformation Helpers (Scale -> Rotate -> Translate & Composition)
// ============================================================================

function translationAffine(dx: number, dy: number): Affine2D {
  return { a: 1, b: 0, c: 0, d: 1, tx: dx, ty: dy };
}

function insertToAffine(insert: InsertCadEntity, blockBasePoint: Point2D): Affine2D {
  const cos = Math.cos(insert.rotation);
  const sin = Math.sin(insert.rotation);
  const a = cos * insert.scaleX;
  const b = -sin * insert.scaleY;
  const c = sin * insert.scaleX;
  const d = cos * insert.scaleY;
  const bx = blockBasePoint.x;
  const by = blockBasePoint.y;
  return {
    a,
    b,
    c,
    d,
    tx: insert.position.x - (a * bx + b * by),
    ty: insert.position.y - (c * bx + d * by),
  };
}

function composeAffine(parent: Affine2D, child: Affine2D): Affine2D {
  return {
    a: parent.a * child.a + parent.b * child.c,
    b: parent.a * child.b + parent.b * child.d,
    c: parent.c * child.a + parent.d * child.c,
    d: parent.c * child.b + parent.d * child.d,
    tx: parent.a * child.tx + parent.b * child.ty + parent.tx,
    ty: parent.c * child.tx + parent.d * child.ty + parent.ty,
  };
}

function applyAffinePoint(m: Affine2D, p: Point2D): Point2D {
  const x = assertBoundedCoord(m.a * p.x + m.b * p.y + m.tx, 'Tọa độ X sau biến đổi Block');
  const y = assertBoundedCoord(m.c * p.x + m.d * p.y + m.ty, 'Tọa độ Y sau biến đổi Block');
  return { x, y };
}

function applyAffineVector(m: Affine2D, v: Point2D): Point2D {
  return {
    x: cleanZero(m.a * v.x + m.b * v.y),
    y: cleanZero(m.c * v.x + m.d * v.y),
  };
}

function analyzeAffine(m: Affine2D): {
  isUniform: boolean;
  uniformScale: number;
  scaleXMag: number;
  scaleYMag: number;
  mirrored: boolean;
  rotationRad: number;
  det: number;
} {
  const col1Len = Math.hypot(m.a, m.c);
  const col2Len = Math.hypot(m.b, m.d);
  const dotCols = m.a * m.b + m.c * m.d;
  const det = m.a * m.d - m.b * m.c;
  const ref = Math.max(1, col1Len, col2Len);
  const isUniform =
    Math.abs(col1Len - col2Len) <= 1e-6 * ref &&
    Math.abs(dotCols) <= 1e-6 * ref * ref;
  const rotationRad = Math.atan2(m.c, m.a);
  return {
    isUniform,
    uniformScale: isUniform ? (col1Len + col2Len) * 0.5 : Math.sqrt(Math.abs(det)),
    scaleXMag: col1Len,
    scaleYMag: col2Len,
    mirrored: det < 0,
    rotationRad,
    det,
  };
}

/**
 * Exact closed-form principal-axis diagonalization of any 2D affine image of a conic arc:
 * P(t) = center + u * cos(t) + v * sin(t), t in [startParam, startParam + sweep].
 * Handles arbitrary uniform/non-uniform scaling, shear, rotation, and reflection.
 */
function transformConicArcToDxfEllipse(
  center: Point2D,
  u: Point2D,
  v: Point2D,
  startParam: number,
  sweep: number,
  full: boolean
): Pick<EllipseCadEntity, 'center' | 'majorAxis' | 'ratio' | 'startParam' | 'endParam'> {
  const u2 = u.x * u.x + u.y * u.y;
  const v2 = v.x * v.x + v.y * v.y;
  const uv = u.x * v.x + u.y * v.y;

  const phi = 0.5 * Math.atan2(2 * uv, u2 - v2);
  const cp = Math.cos(phi);
  const sp = Math.sin(phi);

  const uPrime: Point2D = {
    x: cleanZero(u.x * cp + v.x * sp),
    y: cleanZero(u.y * cp + v.y * sp),
  };
  const vPrime: Point2D = {
    x: cleanZero(-u.x * sp + v.x * cp),
    y: cleanZero(-u.y * sp + v.y * cp),
  };

  const lenU = Math.hypot(uPrime.x, uPrime.y);
  const lenV = Math.hypot(vPrime.x, vPrime.y);

  let majorAxis: Point2D;
  let minorAxis: Point2D;
  let aLen: number;
  let bLen: number;
  let tShift: number;

  if (lenV > lenU) {
    majorAxis = vPrime;
    minorAxis = { x: cleanZero(-uPrime.x), y: cleanZero(-uPrime.y) };
    aLen = lenV;
    bLen = lenU;
    tShift = -phi - Math.PI / 2;
  } else {
    majorAxis = uPrime;
    minorAxis = vPrime;
    aLen = lenU;
    bLen = lenV;
    tShift = -phi;
  }

  assertBoundedCoord(aLen, 'Bán trục lớn ELLIPSE sau biến đổi Block');
  const rawRatio = aLen > EPS ? bLen / aLen : 1;
  const ratio = Math.max(ELLIPSE_MIN_RATIO + 1e-7, Math.min(1, rawRatio));

  if (full) {
    return {
      center,
      majorAxis,
      ratio,
      startParam: 0,
      endParam: TAU,
    };
  }

  const crossMM = majorAxis.x * minorAxis.y - majorAxis.y * minorAxis.x;
  if (crossMM >= 0) {
    const outStart = normalizeAngle(startParam + tShift);
    return {
      center,
      majorAxis,
      ratio,
      startParam: outStart,
      endParam: outStart + sweep,
    };
  }

  // Mirrored conic arc: DXF ELLIPSE always sweeps CCW from majorAxis toward rot90CCW(majorAxis).
  const s1 = startParam + tShift;
  const s2 = s1 + sweep;
  const outStart = normalizeAngle(-s2);
  return {
    center,
    majorAxis,
    ratio,
    startParam: outStart,
    endParam: outStart + sweep,
  };
}

function transformPolylineVertices(
  vertices: readonly PolylineVertex[],
  closed: boolean,
  m: Affine2D,
  info: ReturnType<typeof analyzeAffine>
): PolylineVertex[] {
  const n = vertices.length;
  if (n === 0) return [];

  const hasBulge = vertices.some(
    (v) => v.bulge !== undefined && Number.isFinite(v.bulge) && Math.abs(v.bulge) > BULGE_EPS
  );

  if (!hasBulge || info.isUniform) {
    return vertices.map((v) => {
      const pt = applyAffinePoint(m, v);
      const out: PolylineVertex = { x: pt.x, y: pt.y };
      if (v.bulge !== undefined && Number.isFinite(v.bulge) && Math.abs(v.bulge) > BULGE_EPS) {
        out.bulge = info.mirrored ? -v.bulge : v.bulge;
      }
      return out;
    });
  }

  // Non-uniform scale on bulged polyline: subdivide bulged segments cleanly before transforming
  // so elliptical arcs stay geometrically accurate.
  const sampled: PolylineVertex[] = [];
  const segCount = closed ? n : n - 1;
  const steps = 24;

  for (let i = 0; i < segCount; i++) {
    const p1 = vertices[i];
    const p2 = vertices[(i + 1) % n];
    if (i === 0) {
      sampled.push(applyAffinePoint(m, p1));
    }
    const arc = bulgeToArc(p1, p2, p1.bulge);
    const isClosingEnd = closed && i === segCount - 1;

    if (!arc) {
      if (!isClosingEnd) {
        sampled.push(applyAffinePoint(m, p2));
      }
      continue;
    }

    const limit = isClosingEnd ? steps - 1 : steps;
    for (let s = 1; s <= limit; s++) {
      if (s === steps) {
        sampled.push(applyAffinePoint(m, p2));
      } else {
        const angle = arc.startAngle + (arc.sweep * s) / steps;
        const pt: Point2D = {
          x: arc.center.x + arc.radius * Math.cos(angle),
          y: arc.center.y + arc.radius * Math.sin(angle),
        };
        sampled.push(applyAffinePoint(m, pt));
      }
    }
  }

  return sampled;
}

// ============================================================================
// AutoCAD Layer `0` & `ByBlock` Inheritance Resolution
// ============================================================================

function getEntityInheritedStyle(entity: AnyCadEntity): InheritedStyle {
  const styled = entity as EntityWithOptionalStyle;
  return {
    layer: entity.layer,
    color: entity.color,
    ...(styled.lineType !== undefined ? { lineType: styled.lineType } : {}),
    ...(styled.lineWeight !== undefined ? { lineWeight: styled.lineWeight } : {}),
    visible: entity.visible,
    locked: entity.locked,
  };
}

function resolveChildStyle(
  child: AnyCadEntity,
  parentStyle: InheritedStyle
): InheritedStyle {
  const childStyled = child as EntityWithOptionalStyle;
  const layer = child.layer === '0' ? parentStyle.layer : child.layer;
  const color =
    child.color.trim().toLowerCase() === 'byblock' ? parentStyle.color : child.color;

  const rawLineType = childStyled.lineType;
  const lineType =
    rawLineType !== undefined && rawLineType.trim().toLowerCase() === 'byblock'
      ? parentStyle.lineType
      : rawLineType;

  const rawLineWeight = childStyled.lineWeight;
  const lineWeight =
    rawLineWeight !== undefined && rawLineWeight.trim().toLowerCase() === 'byblock'
      ? parentStyle.lineWeight
      : rawLineWeight;

  return {
    layer,
    color,
    ...(lineType !== undefined ? { lineType } : {}),
    ...(lineWeight !== undefined ? { lineWeight } : {}),
    visible: child.visible && parentStyle.visible,
    locked: child.locked || parentStyle.locked,
  };
}

function applyResolvedStyle<T extends AnyCadEntity>(
  entity: T,
  style: InheritedStyle,
  id: string
): T {
  const base = {
    ...entity,
    id,
    layer: style.layer,
    color: style.color,
    visible: style.visible,
    locked: style.locked,
  } as EntityWithOptionalStyle;

  if (style.lineType !== undefined) {
    base.lineType = style.lineType;
  } else {
    delete base.lineType;
  }

  if (style.lineWeight !== undefined) {
    base.lineWeight = style.lineWeight;
  } else {
    delete base.lineWeight;
  }

  return base as T;
}

// ============================================================================
// Entity Affine Transformer
// ============================================================================

function transformSinglePrimitive(
  entity: AnyCadEntity,
  m: Affine2D,
  style: InheritedStyle,
  nextId: string
): AnyCadEntity {
  const info = analyzeAffine(m);
  const srcStyled = entity as EntityWithOptionalStyle;

  switch (entity.type) {
    case 'LINE': {
      const out: LineEntity = {
        ...entity,
        start: applyAffinePoint(m, entity.start),
        end: applyAffinePoint(m, entity.end),
      };
      return applyResolvedStyle(out, style, nextId);
    }

    case 'CIRCLE': {
      const center = applyAffinePoint(m, entity.center);
      if (info.isUniform) {
        const radius = assertBoundedCoord(
          entity.radius * info.uniformScale,
          'Bán kính CIRCLE sau biến đổi Block'
        );
        const out: CircleEntity = {
          ...entity,
          center,
          radius,
        };
        return applyResolvedStyle(out, style, nextId);
      }

      // Non-uniform scale converts CIRCLE -> DXF-normalized ELLIPSE.
      const u = applyAffineVector(m, { x: entity.radius, y: 0 });
      const v = applyAffineVector(m, { x: 0, y: entity.radius });
      const conic = transformConicArcToDxfEllipse(center, u, v, 0, TAU, true);
      const out: EllipseCadEntity = {
        id: nextId,
        type: 'ELLIPSE',
        ...conic,
        layer: style.layer,
        color: style.color,
        visible: style.visible,
        locked: style.locked,
        ...(style.lineType !== undefined ? { lineType: style.lineType } : {}),
        ...(style.lineWeight !== undefined ? { lineWeight: style.lineWeight } : {}),
        ...(srcStyled.cncIntent !== undefined ? { cncIntent: srcStyled.cncIntent } : {}),
      };
      return out;
    }

    case 'ARC': {
      const center = applyAffinePoint(m, entity.center);
      if (info.isUniform) {
        const radius = assertBoundedCoord(
          entity.radius * info.uniformScale,
          'Bán kính ARC sau biến đổi Block'
        );
        const pStart = applyAffinePoint(m, arcPoint(entity, entity.startAngle));
        const pEnd = applyAffinePoint(m, arcPoint(entity, entity.endAngle));
        const aStart = normalizeAngle(Math.atan2(pStart.y - center.y, pStart.x - center.x));
        const aEnd = normalizeAngle(Math.atan2(pEnd.y - center.y, pEnd.x - center.x));

        const out: ArcEntity = {
          ...entity,
          center,
          radius,
          startAngle: info.mirrored ? aEnd : aStart,
          endAngle: info.mirrored ? aStart : aEnd,
        };
        return applyResolvedStyle(out, style, nextId);
      }

      // Non-uniform scale converts ARC -> elliptical arc (ELLIPSE).
      const sweep = arcSweep(entity);
      const u = applyAffineVector(m, { x: entity.radius, y: 0 });
      const v = applyAffineVector(m, { x: 0, y: entity.radius });
      const conic = transformConicArcToDxfEllipse(center, u, v, entity.startAngle, sweep, false);
      const out: EllipseCadEntity = {
        id: nextId,
        type: 'ELLIPSE',
        ...conic,
        layer: style.layer,
        color: style.color,
        visible: style.visible,
        locked: style.locked,
        ...(style.lineType !== undefined ? { lineType: style.lineType } : {}),
        ...(style.lineWeight !== undefined ? { lineWeight: style.lineWeight } : {}),
        ...(srcStyled.cncIntent !== undefined ? { cncIntent: srcStyled.cncIntent } : {}),
      };
      return out;
    }

    case 'POLYLINE': {
      const out: PolylineEntity = {
        ...entity,
        vertices: transformPolylineVertices(entity.vertices, entity.closed, m, info),
      };
      return applyResolvedStyle(out, style, nextId);
    }

    case 'ELLIPSE': {
      const center = applyAffinePoint(m, entity.center);
      const u = applyAffineVector(m, entity.majorAxis);
      const v = applyAffineVector(m, ellipseMinorAxis(entity));
      const full = isFullEllipse(entity);
      const sweep = full ? TAU : ellipseSweep(entity);
      const conic = transformConicArcToDxfEllipse(center, u, v, entity.startParam, sweep, full);
      const out: EllipseCadEntity = {
        ...entity,
        ...conic,
      };
      return applyResolvedStyle(out, style, nextId);
    }

    case 'SPLINE': {
      const out: SplineCadEntity = {
        ...entity,
        controlPoints: entity.controlPoints.map((pt) => applyAffinePoint(m, pt)),
        ...(entity.fitPoints
          ? { fitPoints: entity.fitPoints.map((pt) => applyAffinePoint(m, pt)) }
          : {}),
        ...(entity.knots ? { knots: [...entity.knots] } : {}),
        ...(entity.weights ? { weights: [...entity.weights] } : {}),
      };
      return applyResolvedStyle(out, style, nextId);
    }

    case 'XLINE':
    case 'RAY': {
      const origin = applyAffinePoint(m, entity.origin);
      const rawDir = applyAffineVector(m, entity.direction);
      const len = Math.hypot(rawDir.x, rawDir.y);
      const direction: Point2D =
        len > EPS ? { x: cleanZero(rawDir.x / len), y: cleanZero(rawDir.y / len) } : { x: 1, y: 0 };
      const out: XLineCadEntity | RayCadEntity = {
        ...entity,
        origin,
        direction,
      };
      return applyResolvedStyle(out, style, nextId);
    }

    case 'TEXT': {
      const position = applyAffinePoint(m, entity.position);
      const textBasis = applyAffineVector(m, {
        x: Math.cos(entity.rotation),
        y: Math.sin(entity.rotation),
      });
      const rotation = normalizeAngle(Math.atan2(textBasis.y, textBasis.x));
      const height = Math.max(
        EPS,
        assertBoundedCoord(entity.height * info.scaleYMag, 'Chiều cao TEXT sau biến đổi Block')
      );
      const out: TextCadEntity = {
        ...entity,
        position,
        height,
        rotation,
      };
      return applyResolvedStyle(out, style, nextId);
    }

    case 'MTEXT': {
      const position = applyAffinePoint(m, entity.position);
      const textBasis = applyAffineVector(m, {
        x: Math.cos(entity.rotation),
        y: Math.sin(entity.rotation),
      });
      const rotation = normalizeAngle(Math.atan2(textBasis.y, textBasis.x));
      const height = Math.max(
        EPS,
        assertBoundedCoord(entity.height * info.scaleYMag, 'Chiều cao MTEXT sau biến đổi Block')
      );
      const width = Math.max(
        EPS,
        assertBoundedCoord(entity.width * info.scaleXMag, 'Chiều rộng MTEXT sau biến đổi Block')
      );
      const out: MTextCadEntity = {
        ...entity,
        position,
        height,
        width,
        rotation,
      };
      return applyResolvedStyle(out, style, nextId);
    }

    case 'DIMENSION': {
      const out: DimensionCadEntity = {
        ...entity,
        defPoint1: applyAffinePoint(m, entity.defPoint1),
        ...(entity.defPoint2 ? { defPoint2: applyAffinePoint(m, entity.defPoint2) } : {}),
        ...(entity.defPoint3 ? { defPoint3: applyAffinePoint(m, entity.defPoint3) } : {}),
        textPosition: applyAffinePoint(m, entity.textPosition),
        ...(entity.rotation !== undefined
          ? { rotation: normalizeAngle(entity.rotation + info.rotationRad) }
          : {}),
        ...(entity.measurement !== undefined && entity.kind !== 'angular'
          ? { measurement: entity.measurement * info.uniformScale }
          : {}),
      };
      return applyResolvedStyle(out, style, nextId);
    }

    case 'MLEADER': {
      const out: MLeaderCadEntity = {
        ...entity,
        vertices: entity.vertices.map((pt) => applyAffinePoint(m, pt)),
        textPosition: applyAffinePoint(m, entity.textPosition),
        height: Math.max(
          EPS,
          assertBoundedCoord(entity.height * info.scaleYMag, 'Chiều cao MLEADER sau biến đổi Block')
        ),
        ...(entity.arrowSize !== undefined
          ? { arrowSize: entity.arrowSize * info.uniformScale }
          : {}),
      };
      return applyResolvedStyle(out, style, nextId);
    }

    case 'HATCH': {
      const loops: HatchLoop[] = entity.loops.map((loop) => ({
        closed: loop.closed,
        vertices: transformPolylineVertices(loop.vertices, loop.closed, m, info),
      }));
      const hatchDir = applyAffineVector(m, {
        x: Math.cos(entity.angle),
        y: Math.sin(entity.angle),
      });
      const angle = normalizeAngle(Math.atan2(hatchDir.y, hatchDir.x));
      const out: HatchCadEntity = {
        ...entity,
        loops,
        scale: Math.max(EPS, entity.scale * info.uniformScale),
        angle,
      };
      return applyResolvedStyle(out, style, nextId);
    }

    case 'CENTERMARK': {
      const out: CenterMarkCadEntity = {
        ...entity,
        center: applyAffinePoint(m, entity.center),
        radius: assertBoundedCoord(
          entity.radius * info.uniformScale,
          'Bán kính CENTERMARK sau biến đổi Block'
        ),
        ...(entity.crossSize !== undefined
          ? { crossSize: entity.crossSize * info.uniformScale }
          : {}),
        ...(entity.extension !== undefined
          ? { extension: entity.extension * info.uniformScale }
          : {}),
      };
      return applyResolvedStyle(out, style, nextId);
    }

    case 'CENTERLINE': {
      const out: CenterLineCadEntity = {
        ...entity,
        start: applyAffinePoint(m, entity.start),
        end: applyAffinePoint(m, entity.end),
        ...(entity.extension !== undefined
          ? { extension: entity.extension * info.uniformScale }
          : {}),
      };
      return applyResolvedStyle(out, style, nextId);
    }

    case 'INSERT': {
      // Used when translating an INSERT into block-local space inside defineBlock.
      const out: InsertCadEntity = {
        ...entity,
        position: applyAffinePoint(m, entity.position),
        scaleX: entity.scaleX * info.scaleXMag,
        scaleY: entity.scaleY * info.scaleYMag,
        rotation: normalizeAngle(entity.rotation + info.rotationRad),
        ...(entity.attributes ? { attributes: { ...entity.attributes } } : {}),
      };
      return applyResolvedStyle(out, style, nextId);
    }
  }
}

// ============================================================================
// Public Contract Functions (#25 F-BLOCK-INSERT-EXPLODE)
// ============================================================================

/**
 * Define a named `BlockDefinition` with primitives translated relative to `basePoint`
 * (so block local origin `(0, 0)` equals `basePoint`).
 *
 * Modes:
 * - `'convert'`: removes source entities and returns 1 `INSERT` placed at `basePoint`.
 * - `'retain'`: keeps source entities and returns `createdInsert: null`.
 * - `'delete'`: removes source entities and returns `createdInsert: null`.
 */
export function defineBlock(params: DefineBlockParams): DefineBlockResult {
  const cleanName = validateBlockName(params.name, params.existingBlocks);
  const basePoint = assertPoint(params.basePoint, 'Điểm gốc Base Point của Block');

  if (!params.sourceEntities || params.sourceEntities.length === 0) {
    throw new Error('Cần chọn ít nhất 1 đối tượng hiển thị và không khóa để tạo Block.');
  }

  for (const entity of params.sourceEntities) {
    if (!entity.visible || entity.locked) {
      throw new Error('Tất cả đối tượng tạo Block phải đang hiển thị và không bị khóa.');
    }
    if (entity.type === 'INSERT') {
      if (createsCycle(cleanName.toLowerCase(), entity.blockName, params.existingBlocks)) {
        throw new Error(
          `Phát hiện tham chiếu vòng (cycle) tới Block "${cleanName}"; không thể tạo Block tự tham chiếu.`
        );
      }
    }
  }

  const toLocal = translationAffine(-basePoint.x, -basePoint.y);
  const localEntities: AnyCadEntity[] = params.sourceEntities.map((entity) =>
    transformSinglePrimitive(entity, toLocal, getEntityInheritedStyle(entity), entity.id)
  );

  const block: BlockDefinition = {
    name: cleanName,
    basePoint: { x: 0, y: 0 },
    entities: localEntities,
    ...(params.description !== undefined && params.description.trim()
      ? { description: params.description.trim() }
      : {}),
  };

  const nextBlocks = new Map<string, BlockDefinition>(params.existingBlocks);
  nextBlocks.set(cleanName, block);

  const removedSourceIds =
    params.mode === 'retain' ? [] : params.sourceEntities.map((entity) => entity.id);

  let createdInsert: InsertCadEntity | null = null;
  if (params.mode === 'convert') {
    createdInsert = createBlockInsert({
      id: params.insertId,
      blockName: cleanName,
      position: basePoint,
      scaleX: 1,
      scaleY: 1,
      rotationDeg: 0,
      existingBlocks: nextBlocks,
      layer: params.insertLayer,
      color: params.insertColor,
      lineType: params.insertLineType,
      lineWeight: params.insertLineWeight,
    });
  }

  return {
    block,
    nextBlocks,
    removedSourceIds,
    createdInsert,
  };
}

/**
 * Create a validated `INSERT` block reference at `position` with `(scaleX, scaleY)` and `rotationDeg`.
 * Rejects missing blocks, out-of-range coordinates (`±1e6 mm`), and zero/tiny scales (`|scale| <= 1e-4`).
 */
export function createBlockInsert(params: CreateBlockInsertParams): InsertCadEntity {
  const def = findBlockByName(params.existingBlocks, params.blockName);
  if (!def) {
    throw new Error(`Không tìm thấy định nghĩa Block "${params.blockName}".`);
  }

  const position = assertPoint(params.position, 'Vị trí chèn Block (Insert)');

  const scaleX = params.scaleX;
  const scaleY = params.scaleY ?? params.scaleX;

  if (
    !Number.isFinite(scaleX) ||
    Math.abs(scaleX) <= BLOCK_MIN_SCALE ||
    Math.abs(scaleX) > COORD_LIMIT
  ) {
    throw new Error(
      `Tỉ lệ chèn Block (Scale X) phải khác 0, có độ lớn > ${BLOCK_MIN_SCALE} và ≤ 1.000.000.`
    );
  }
  if (
    !Number.isFinite(scaleY) ||
    Math.abs(scaleY) <= BLOCK_MIN_SCALE ||
    Math.abs(scaleY) > COORD_LIMIT
  ) {
    throw new Error(
      `Tỉ lệ chèn Block (Scale Y) phải khác 0, có độ lớn > ${BLOCK_MIN_SCALE} và ≤ 1.000.000.`
    );
  }
  if (!Number.isFinite(params.rotationDeg) || Math.abs(params.rotationDeg) > 360000) {
    throw new Error('Góc xoay chèn Block (Rotation) phải là số hữu hạn.');
  }

  const rotation = normalizeAngle((params.rotationDeg * Math.PI) / 180);

  const insert: InsertCadEntity = {
    id: params.id && params.id.trim() ? params.id : crypto.randomUUID(),
    type: 'INSERT',
    blockName: def.name,
    position,
    scaleX,
    scaleY,
    rotation,
    layer: params.layer,
    color: params.color,
    visible: params.visible ?? true,
    locked: params.locked ?? false,
    ...(params.lineType !== undefined ? { lineType: params.lineType } : {}),
    ...(params.lineWeight !== undefined ? { lineWeight: params.lineWeight } : {}),
    ...(params.cncIntent !== undefined ? { cncIntent: params.cncIntent } : {}),
    ...(params.attributes ? { attributes: { ...params.attributes } } : {}),
  };

  return insert;
}

/**
 * Recursively expand an `INSERT` entity into world-space transformed primitives
 * for rendering, hit-testing, bounding-box calculation, and plotting.
 *
 * Applies AutoCAD Layer `0` and `ByBlock` inheritance rules and guards against
 * cyclic block definitions and excessive nesting (`maxDepth = 8`).
 */
export function expandInsertPrimitives(
  insert: InsertCadEntity,
  blocks: ReadonlyMap<string, BlockDefinition>,
  maxDepth = BLOCK_MAX_NESTING_DEPTH
): AnyCadEntity[] {
  const result: AnyCadEntity[] = [];
  const depthLimit = Math.max(1, Math.floor(maxDepth));

  const expandRecursive = (
    curInsert: InsertCadEntity,
    parentAffine: Affine2D | null,
    parentStyle: InheritedStyle,
    depth: number,
    ancestors: ReadonlySet<string>,
    idPrefix: string
  ) => {
    if (depth > depthLimit) return;
    const def = findBlockByName(blocks, curInsert.blockName);
    if (!def) return;

    const keyLower = def.name.toLowerCase();
    if (ancestors.has(keyLower)) return;

    const nextAncestors = new Set(ancestors);
    nextAncestors.add(keyLower);

    const localAffine = insertToAffine(curInsert, def.basePoint);
    const totalAffine = parentAffine ? composeAffine(parentAffine, localAffine) : localAffine;

    for (let i = 0; i < def.entities.length; i++) {
      const child = def.entities[i];
      const resolvedStyle = resolveChildStyle(child, parentStyle);
      const synthId = `${idPrefix}::${i}`;

      if (child.type === 'INSERT') {
        if (depth < depthLimit) {
          expandRecursive(child, totalAffine, resolvedStyle, depth + 1, nextAncestors, synthId);
        }
        continue;
      }

      result.push(transformSinglePrimitive(child, totalAffine, resolvedStyle, synthId));
    }
  };

  expandRecursive(
    insert,
    null,
    getEntityInheritedStyle(insert),
    1,
    new Set<string>(),
    insert.id
  );

  return result;
}

/**
 * Explode an `INSERT` entity into independent, editable world-space primitives
 * with fresh `crypto.randomUUID()` IDs and AutoCAD Layer `0` / `ByBlock` inheritance applied.
 */
export function explodeInsertEntity(
  insert: InsertCadEntity,
  blocks: ReadonlyMap<string, BlockDefinition>,
  maxDepth = BLOCK_MAX_NESTING_DEPTH
): AnyCadEntity[] {
  const def = findBlockByName(blocks, insert.blockName);
  if (!def) {
    throw new Error(`Không tìm thấy định nghĩa Block "${insert.blockName}" để Explode.`);
  }
  const expanded = expandInsertPrimitives(insert, blocks, maxDepth);
  return expanded.map((primitive) => ({
    ...primitive,
    id: crypto.randomUUID(),
  }));
}

// ============================================================================
// Bounding Box Computation for Entities & Block Inserts
// ============================================================================

function mergeBoxes(boxes: readonly (BoundingBox | null)[]): BoundingBox | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;

  for (const box of boxes) {
    if (!box) continue;
    if (
      !Number.isFinite(box.minX) ||
      !Number.isFinite(box.minY) ||
      !Number.isFinite(box.maxX) ||
      !Number.isFinite(box.maxY)
    ) {
      continue;
    }
    found = true;
    if (box.minX < minX) minX = box.minX;
    if (box.minY < minY) minY = box.minY;
    if (box.maxX > maxX) maxX = box.maxX;
    if (box.maxY > maxY) maxY = box.maxY;
  }

  return found ? { minX, minY, maxX, maxY } : null;
}

function pointsBoundingBox(points: readonly Point2D[]): BoundingBox | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let count = 0;

  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    count++;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return count > 0 ? { minX, minY, maxX, maxY } : null;
}

function arcBoundingBox(arc: ArcEntity): BoundingBox {
  const sweep = arcSweep(arc);
  const pts: Point2D[] = [arcPoint(arc, arc.startAngle), arcPoint(arc, arc.endAngle)];
  const cardinals = [0, Math.PI / 2, Math.PI, 1.5 * Math.PI];
  for (const angle of cardinals) {
    const delta = normalizeAngle(angle - arc.startAngle);
    if (delta <= sweep + ANG_TOL || TAU - delta <= ANG_TOL) {
      pts.push(arcPoint(arc, angle));
    }
  }
  return pointsBoundingBox(pts)!;
}

/**
 * Compute an axis-aligned world-space bounding box for any finite `AnyCadEntity`.
 * Infinite guides (`XLINE`, `RAY`) return `null`.
 */
export function computeEntityBoundingBox(
  entity: AnyCadEntity,
  blocks?: ReadonlyMap<string, BlockDefinition>
): BoundingBox | null {
  switch (entity.type) {
    case 'LINE':
      return pointsBoundingBox([entity.start, entity.end]);

    case 'CIRCLE':
      return {
        minX: entity.center.x - entity.radius,
        minY: entity.center.y - entity.radius,
        maxX: entity.center.x + entity.radius,
        maxY: entity.center.y + entity.radius,
      };

    case 'ARC':
      return arcBoundingBox(entity);

    case 'POLYLINE': {
      const sampled = sampleBulgedPolyline(entity.vertices, entity.closed, 24);
      return pointsBoundingBox(sampled);
    }

    case 'ELLIPSE':
      return ellipseBoundingBox(entity);

    case 'SPLINE':
      return splineBoundingBox(entity, 24);

    case 'XLINE':
    case 'RAY':
      return null;

    case 'TEXT': {
      const approxWidth = Math.max(entity.height * 0.6, entity.text.length * entity.height * 0.62);
      const c = Math.cos(entity.rotation);
      const s = Math.sin(entity.rotation);
      const x0 = entity.position.x;
      const y0 = entity.position.y;
      const h = entity.height;
      return pointsBoundingBox([
        { x: x0, y: y0 },
        { x: x0 + approxWidth * c, y: y0 + approxWidth * s },
        { x: x0 - h * s, y: y0 + h * c },
        { x: x0 + approxWidth * c - h * s, y: y0 + approxWidth * s + h * c },
      ]);
    }

    case 'MTEXT': {
      const lines = entity.text.split(/\r?\n/);
      const lineStep = entity.height * (entity.lineSpacing ?? 1.35);
      const totalH = Math.max(entity.height, lines.length * lineStep);
      const w = Math.max(entity.width, entity.height);
      const c = Math.cos(entity.rotation);
      const s = Math.sin(entity.rotation);
      const x0 = entity.position.x;
      const y0 = entity.position.y;
      return pointsBoundingBox([
        { x: x0, y: y0 },
        { x: x0 + w * c, y: y0 + w * s },
        { x: x0 + totalH * s, y: y0 - totalH * c },
        { x: x0 + w * c + totalH * s, y: y0 + w * s - totalH * c },
      ]);
    }

    case 'DIMENSION': {
      const pts: Point2D[] = [entity.defPoint1, entity.textPosition];
      if (entity.defPoint2) pts.push(entity.defPoint2);
      if (entity.defPoint3) pts.push(entity.defPoint3);
      return pointsBoundingBox(pts);
    }

    case 'MLEADER': {
      const approxW = Math.max(entity.height, entity.text.length * entity.height * 0.6);
      return pointsBoundingBox([
        ...entity.vertices,
        entity.textPosition,
        { x: entity.textPosition.x + approxW, y: entity.textPosition.y + entity.height },
      ]);
    }

    case 'HATCH': {
      const pts: Point2D[] = [];
      for (const loop of entity.loops) {
        pts.push(...sampleBulgedPolyline(loop.vertices, loop.closed, 16));
      }
      return pointsBoundingBox(pts);
    }

    case 'CENTERMARK': {
      const ext = entity.radius + (entity.extension ?? entity.radius * 0.25);
      return {
        minX: entity.center.x - ext,
        minY: entity.center.y - ext,
        maxX: entity.center.x + ext,
        maxY: entity.center.y + ext,
      };
    }

    case 'CENTERLINE':
      return pointsBoundingBox([entity.start, entity.end]);

    case 'INSERT':
      return blocks ? computeInsertBoundingBox(entity, blocks) : null;
  }
}

/**
 * Compute the tight world-space axis-aligned bounding box of an `INSERT` reference
 * by expanding its transformed constituent primitives.
 */
export function computeInsertBoundingBox(
  insert: InsertCadEntity,
  blocks: ReadonlyMap<string, BlockDefinition>
): BoundingBox | null {
  const expanded = expandInsertPrimitives(insert, blocks);
  if (expanded.length === 0) return null;
  return mergeBoxes(expanded.map((primitive) => computeEntityBoundingBox(primitive, blocks)));
}
