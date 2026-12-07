/**
 * Rectangular & Polar Array Pattern Generators (Clean-Room TypeScript)
 *
 * Contracts:
 * - #14 F-ARRAY-RECT (`ARRAYRECT` / `AR` Rectangular)
 * - #15 F-ARRAY-POLAR (`ARRAYPOLAR` / `AR` Polar)
 *
 * Explicit tolerances:
 * - ARRAY_EPS = 1e-7 mm
 * - ARRAY_COORD_LIMIT = 1e6 mm
 * - RECT_ARRAY_MAX_CELLS = 1000
 * - POLAR_ARRAY_MIN_ITEMS = 2, POLAR_ARRAY_MAX_ITEMS = 360
 * - POLAR_FULL_CIRCLE_TOL_DEG = 1e-6 deg
 */

import type { Point2D, PolylineVertex } from '../../lib/dxf-editor/types';
import { GEOM_EPS, normalizeAngle } from './bulgeGeometry';
import type { AnyCadEntity } from './cadEntities';

export const ARRAY_EPS = GEOM_EPS; // 1e-7 mm
export const ARRAY_COORD_LIMIT = 1e6; // ±1,000,000 mm
export const RECT_ARRAY_MAX_CELLS = 1000;
export const POLAR_ARRAY_MIN_ITEMS = 2;
export const POLAR_ARRAY_MAX_ITEMS = 360;
export const POLAR_FULL_CIRCLE_TOL_DEG = 1e-6;

export interface RectArrayParams {
  columns: number;
  rows: number;
  dx: number;
  dy: number;
}

export interface PolarArrayParams {
  center: Point2D;
  items: number;
  fillAngleDeg: number;
  rotateItems: boolean;
}

const SUPPORTED_ARRAY_TYPES = new Set<string>([
  'LINE',
  'CIRCLE',
  'ARC',
  'POLYLINE',
  'ELLIPSE',
  'SPLINE',
]);

function isValidPoint(p: Point2D | null | undefined): p is Point2D {
  return (
    !!p &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    Math.abs(p.x) <= ARRAY_COORD_LIMIT &&
    Math.abs(p.y) <= ARRAY_COORD_LIMIT
  );
}

function checkedPoint(p: Point2D, context: string): Point2D {
  if (!isValidPoint(p)) {
    throw new Error(`${context}: tọa độ kết quả vượt giới hạn hợp lệ ±1.000.000 mm.`);
  }
  return { x: p.x, y: p.y };
}

function checkedVertex(v: PolylineVertex, context: string): PolylineVertex {
  const pt = checkedPoint(v, context);
  if (v.bulge !== undefined) {
    if (!Number.isFinite(v.bulge)) {
      throw new Error(`${context}: giá trị bulge của Polyline không hợp lệ.`);
    }
    return { x: pt.x, y: pt.y, bulge: v.bulge };
  }
  return pt;
}

function validateSourceEntity(entity: AnyCadEntity): void {
  if (!entity.visible) {
    throw new Error('Array không hỗ trợ đối tượng đang ẩn; hãy bỏ chọn đối tượng ẩn.');
  }
  if (entity.locked) {
    throw new Error('Array không hỗ trợ đối tượng đang khóa; hãy mở khóa trước khi nhân bản.');
  }
  if (entity.type === 'XLINE' || entity.type === 'RAY') {
    throw new Error(
      `Array không hỗ trợ đường dựng vô hạn (${entity.type}); hãy cắt hữu hạn thành LINE trước.`
    );
  }
  if (!SUPPORTED_ARRAY_TYPES.has(entity.type)) {
    throw new Error(`Array chưa hỗ trợ nhân bản đối tượng loại ${entity.type}.`);
  }

  switch (entity.type) {
    case 'LINE': {
      if (!isValidPoint(entity.start) || !isValidPoint(entity.end)) {
        throw new Error('Đối tượng LINE nguồn có tọa độ không hợp lệ hoặc vượt ±1.000.000 mm.');
      }
      if (Math.hypot(entity.end.x - entity.start.x, entity.end.y - entity.start.y) <= ARRAY_EPS) {
        throw new Error('Đối tượng LINE nguồn bị suy biến (độ dài <= 1e-7 mm).');
      }
      break;
    }
    case 'CIRCLE': {
      if (
        !isValidPoint(entity.center) ||
        !Number.isFinite(entity.radius) ||
        entity.radius <= ARRAY_EPS ||
        entity.radius > ARRAY_COORD_LIMIT
      ) {
        throw new Error('Đối tượng CIRCLE nguồn có tâm hoặc bán kính không hợp lệ.');
      }
      break;
    }
    case 'ARC': {
      if (
        !isValidPoint(entity.center) ||
        !Number.isFinite(entity.radius) ||
        entity.radius <= ARRAY_EPS ||
        entity.radius > ARRAY_COORD_LIMIT ||
        !Number.isFinite(entity.startAngle) ||
        !Number.isFinite(entity.endAngle)
      ) {
        throw new Error('Đối tượng ARC nguồn có tham số không hợp lệ.');
      }
      break;
    }
    case 'POLYLINE': {
      if (!Array.isArray(entity.vertices) || entity.vertices.length < 2) {
        throw new Error('Đối tượng POLYLINE nguồn cần tối thiểu 2 đỉnh hợp lệ.');
      }
      for (const v of entity.vertices) {
        if (!isValidPoint(v) || (v.bulge !== undefined && !Number.isFinite(v.bulge))) {
          throw new Error('Đối tượng POLYLINE nguồn có đỉnh hoặc bulge không hợp lệ.');
        }
      }
      break;
    }
    case 'ELLIPSE': {
      const majorLen = Math.hypot(entity.majorAxis.x, entity.majorAxis.y);
      if (
        !isValidPoint(entity.center) ||
        !Number.isFinite(entity.majorAxis.x) ||
        !Number.isFinite(entity.majorAxis.y) ||
        majorLen <= ARRAY_EPS ||
        majorLen > ARRAY_COORD_LIMIT ||
        !Number.isFinite(entity.ratio) ||
        entity.ratio <= 0 ||
        entity.ratio > 1 + 1e-9 ||
        !Number.isFinite(entity.startParam) ||
        !Number.isFinite(entity.endParam)
      ) {
        throw new Error('Đối tượng ELLIPSE nguồn có tham số hình học không hợp lệ.');
      }
      break;
    }
    case 'SPLINE': {
      if (
        !Array.isArray(entity.controlPoints) ||
        entity.controlPoints.length < 2 ||
        !entity.controlPoints.every(isValidPoint)
      ) {
        throw new Error('Đối tượng SPLINE nguồn có danh sách controlPoints không hợp lệ.');
      }
      if (entity.fitPoints && !entity.fitPoints.every(isValidPoint)) {
        throw new Error('Đối tượng SPLINE nguồn có danh sách fitPoints không hợp lệ.');
      }
      break;
    }
  }
}

/**
 * Validates that array sources contain at least one unlocked, visible, finite geometric entity.
 */
export function validateArraySources(sources: readonly AnyCadEntity[]): void {
  if (!Array.isArray(sources) || sources.length < 1) {
    throw new Error('Array yêu cầu chọn ít nhất 1 đối tượng hình học hợp lệ.');
  }
  for (const entity of sources) {
    validateSourceEntity(entity);
  }
}

/**
 * Computes the angular step (degrees) for Polar Array.
 * Full ±360° distributes evenly by `fillAngleDeg / items` to avoid overlapping item 0;
 * partial arcs distribute inclusively from 0° to `fillAngleDeg` by `fillAngleDeg / (items - 1)`.
 */
export function computePolarStepAngleDeg(items: number, fillAngleDeg: number): number {
  const isFullCircle = Math.abs(Math.abs(fillAngleDeg) - 360) <= POLAR_FULL_CIRCLE_TOL_DEG;
  return isFullCircle ? fillAngleDeg / items : fillAngleDeg / (items - 1);
}

/**
 * Computes an entity's local reference anchor used when orbiting with `rotateItems = false`.
 * - LINE: midpoint
 * - CIRCLE / ARC / ELLIPSE: geometric center
 * - POLYLINE: vertex centroid
 * - SPLINE: fitPoints centroid (if present and non-empty), otherwise controlPoints centroid
 */
export function getEntityReferenceAnchor(entity: AnyCadEntity): Point2D {
  switch (entity.type) {
    case 'LINE':
      return {
        x: (entity.start.x + entity.end.x) / 2,
        y: (entity.start.y + entity.end.y) / 2,
      };
    case 'CIRCLE':
    case 'ARC':
    case 'ELLIPSE':
      return { x: entity.center.x, y: entity.center.y };
    case 'POLYLINE': {
      const n = entity.vertices.length;
      if (n === 0) return { x: 0, y: 0 };
      let sx = 0;
      let sy = 0;
      for (const v of entity.vertices) {
        sx += v.x;
        sy += v.y;
      }
      return { x: sx / n, y: sy / n };
    }
    case 'SPLINE': {
      const pts =
        entity.fitPoints && entity.fitPoints.length > 0
          ? entity.fitPoints
          : entity.controlPoints;
      const n = pts.length;
      if (n === 0) return { x: 0, y: 0 };
      let sx = 0;
      let sy = 0;
      for (const p of pts) {
        sx += p.x;
        sy += p.y;
      }
      return { x: sx / n, y: sy / n };
    }
    default:
      throw new Error(`Không xác định được điểm neo cho đối tượng loại ${entity.type}.`);
  }
}

function translatePoint(p: Point2D, dx: number, dy: number, context: string): Point2D {
  return checkedPoint({ x: p.x + dx, y: p.y + dy }, context);
}

function rotatePointAround(
  p: Point2D,
  center: Point2D,
  cos: number,
  sin: number,
  context: string
): Point2D {
  const rx = p.x - center.x;
  const ry = p.y - center.y;
  return checkedPoint(
    {
      x: center.x + rx * cos - ry * sin,
      y: center.y + rx * sin + ry * cos,
    },
    context
  );
}

function cloneTranslatedEntity(
  source: AnyCadEntity,
  dx: number,
  dy: number,
  context: string
): AnyCadEntity {
  const id = crypto.randomUUID();
  switch (source.type) {
    case 'LINE':
      return {
        ...source,
        id,
        start: translatePoint(source.start, dx, dy, context),
        end: translatePoint(source.end, dx, dy, context),
      };
    case 'CIRCLE':
      return {
        ...source,
        id,
        center: translatePoint(source.center, dx, dy, context),
      };
    case 'ARC':
      return {
        ...source,
        id,
        center: translatePoint(source.center, dx, dy, context),
      };
    case 'POLYLINE':
      return {
        ...source,
        id,
        vertices: source.vertices.map((v) =>
          checkedVertex(
            v.bulge !== undefined
              ? { x: v.x + dx, y: v.y + dy, bulge: v.bulge }
              : { x: v.x + dx, y: v.y + dy },
            context
          )
        ),
      };
    case 'ELLIPSE':
      return {
        ...source,
        id,
        center: translatePoint(source.center, dx, dy, context),
        majorAxis: { x: source.majorAxis.x, y: source.majorAxis.y },
      };
    case 'SPLINE':
      return {
        ...source,
        id,
        controlPoints: source.controlPoints.map((p) => translatePoint(p, dx, dy, context)),
        ...(source.fitPoints
          ? { fitPoints: source.fitPoints.map((p) => translatePoint(p, dx, dy, context)) }
          : {}),
        ...(source.knots ? { knots: [...source.knots] } : {}),
        ...(source.weights ? { weights: [...source.weights] } : {}),
      };
    default:
      throw new Error(`Array chưa hỗ trợ nhân bản đối tượng loại ${source.type}.`);
  }
}

function cloneRotatedEntity(
  source: AnyCadEntity,
  center: Point2D,
  angleRad: number,
  context: string
): AnyCadEntity {
  const id = crypto.randomUUID();
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);

  switch (source.type) {
    case 'LINE':
      return {
        ...source,
        id,
        start: rotatePointAround(source.start, center, cos, sin, context),
        end: rotatePointAround(source.end, center, cos, sin, context),
      };
    case 'CIRCLE':
      return {
        ...source,
        id,
        center: rotatePointAround(source.center, center, cos, sin, context),
      };
    case 'ARC':
      return {
        ...source,
        id,
        center: rotatePointAround(source.center, center, cos, sin, context),
        startAngle: normalizeAngle(source.startAngle + angleRad),
        endAngle: normalizeAngle(source.endAngle + angleRad),
      };
    case 'POLYLINE':
      return {
        ...source,
        id,
        vertices: source.vertices.map((v) => {
          const rotated = rotatePointAround(v, center, cos, sin, context);
          return v.bulge !== undefined
            ? { x: rotated.x, y: rotated.y, bulge: v.bulge }
            : rotated;
        }),
      };
    case 'ELLIPSE': {
      const nextMajorAxis: Point2D = {
        x: source.majorAxis.x * cos - source.majorAxis.y * sin,
        y: source.majorAxis.x * sin + source.majorAxis.y * cos,
      };
      return {
        ...source,
        id,
        center: rotatePointAround(source.center, center, cos, sin, context),
        majorAxis: nextMajorAxis,
      };
    }
    case 'SPLINE':
      return {
        ...source,
        id,
        controlPoints: source.controlPoints.map((p) =>
          rotatePointAround(p, center, cos, sin, context)
        ),
        ...(source.fitPoints
          ? {
              fitPoints: source.fitPoints.map((p) =>
                rotatePointAround(p, center, cos, sin, context)
              ),
            }
          : {}),
        ...(source.knots ? { knots: [...source.knots] } : {}),
        ...(source.weights ? { weights: [...source.weights] } : {}),
      };
    default:
      throw new Error(`Array chưa hỗ trợ nhân bản đối tượng loại ${source.type}.`);
  }
}

/**
 * Generates `(columns * rows - 1)` translated copies of `sources` on an orthogonal grid
 * `(c * dx, r * dy)` for `(c, r) != (0, 0)`.
 *
 * Non-associative: each returned entity is an independent clone with a fresh UUID,
 * preserving layer, color, lineType, lineWeight, bulge, ELLIPSE, and SPLINE metadata.
 */
export function generateRectArray(
  sources: readonly AnyCadEntity[],
  params: RectArrayParams
): AnyCadEntity[] {
  validateArraySources(sources);

  const { columns, rows, dx, dy } = params;
  if (!Number.isInteger(columns) || columns < 1) {
    throw new Error('Số cột (Columns) của Rectangular Array phải là số nguyên >= 1.');
  }
  if (!Number.isInteger(rows) || rows < 1) {
    throw new Error('Số hàng (Rows) của Rectangular Array phải là số nguyên >= 1.');
  }

  const totalCells = columns * rows;
  if (totalCells < 2) {
    throw new Error(
      'Rectangular Array yêu cầu tổng số ô (Columns × Rows) tối thiểu là 2.'
    );
  }
  if (totalCells > RECT_ARRAY_MAX_CELLS) {
    throw new Error(
      `Rectangular Array vượt giới hạn an toàn tối đa ${RECT_ARRAY_MAX_CELLS} phần tử (đã nhập: ${totalCells}).`
    );
  }

  if (!Number.isFinite(dx) || Math.abs(dx) > ARRAY_COORD_LIMIT) {
    throw new Error('Khoảng cách cột ΔX không hợp lệ hoặc vượt ±1.000.000 mm.');
  }
  if (!Number.isFinite(dy) || Math.abs(dy) > ARRAY_COORD_LIMIT) {
    throw new Error('Khoảng cách hàng ΔY không hợp lệ hoặc vượt ±1.000.000 mm.');
  }
  if (columns > 1 && Math.abs(dx) <= ARRAY_EPS) {
    throw new Error('Khoảng cách cột ΔX phải lớn hơn 1e-7 mm khi Columns > 1.');
  }
  if (rows > 1 && Math.abs(dy) <= ARRAY_EPS) {
    throw new Error('Khoảng cách hàng ΔY phải lớn hơn 1e-7 mm khi Rows > 1.');
  }

  const clones: AnyCadEntity[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      if (c === 0 && r === 0) continue;
      const ox = c * dx;
      const oy = r * dy;
      for (const source of sources) {
        clones.push(cloneTranslatedEntity(source, ox, oy, 'Rectangular Array'));
      }
    }
  }
  return clones;
}

/**
 * Generates `(items - 1)` radial copies of `sources` around `center`.
 *
 * - Full circle (`|Math.abs(fillAngleDeg) - 360| <= 1e-6`): `stepDeg = fillAngleDeg / items`
 * - Partial sweep (`|fillAngleDeg| < 360`): `stepDeg = fillAngleDeg / (items - 1)`
 * - `rotateItems = true`: rigid rotation around `center` by `k * stepRad`
 * - `rotateItems = false`: orbits each entity's local reference anchor around `center`
 *   and translates without rotating the entity's orientation.
 */
export function generatePolarArray(
  sources: readonly AnyCadEntity[],
  params: PolarArrayParams
): AnyCadEntity[] {
  validateArraySources(sources);

  const { center, items, fillAngleDeg, rotateItems } = params;
  if (!isValidPoint(center)) {
    throw new Error('Tâm Polar Array không hợp lệ hoặc vượt giới hạn ±1.000.000 mm.');
  }
  if (
    !Number.isInteger(items) ||
    items < POLAR_ARRAY_MIN_ITEMS ||
    items > POLAR_ARRAY_MAX_ITEMS
  ) {
    throw new Error(
      `Số phần tử Polar Array (Items) phải là số nguyên trong khoảng [${POLAR_ARRAY_MIN_ITEMS}, ${POLAR_ARRAY_MAX_ITEMS}].`
    );
  }
  if (
    !Number.isFinite(fillAngleDeg) ||
    Math.abs(fillAngleDeg) < 1 ||
    Math.abs(fillAngleDeg) > 360
  ) {
    throw new Error(
      'Góc quét Fill Angle của Polar Array phải nằm trong [-360°, 360°] với |Fill Angle| >= 1°.'
    );
  }

  const stepDeg = computePolarStepAngleDeg(items, fillAngleDeg);
  const stepRad = (stepDeg * Math.PI) / 180;
  const clones: AnyCadEntity[] = [];

  for (let k = 1; k < items; k++) {
    const angleRad = k * stepRad;
    if (rotateItems) {
      for (const source of sources) {
        clones.push(cloneRotatedEntity(source, center, angleRad, 'Polar Array'));
      }
    } else {
      const cos = Math.cos(angleRad);
      const sin = Math.sin(angleRad);
      for (const source of sources) {
        const anchor = getEntityReferenceAnchor(source);
        const rx = anchor.x - center.x;
        const ry = anchor.y - center.y;
        const orbitedX = center.x + rx * cos - ry * sin;
        const orbitedY = center.y + rx * sin + ry * cos;
        const tx = orbitedX - anchor.x;
        const ty = orbitedY - anchor.y;
        clones.push(cloneTranslatedEntity(source, tx, ty, 'Polar Array'));
      }
    }
  }

  return clones;
}
