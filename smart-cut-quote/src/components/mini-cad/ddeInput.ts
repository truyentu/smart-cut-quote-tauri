import type { Point2D } from '../../lib/dxf-editor/types';

export const EPS = 1e-7;
export const ANG_TOL = 1e-9;
export const COORD_LIMIT = 1e6;
export const MAX_ANGLE_DEG = 3600;

const NUMBER_PATTERN = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?';
const ANGLE_LOCK_RE = new RegExp(`^<\\s*(${NUMBER_PATTERN})$`, 'i');
const ANGLE_LOCK_NON_FINITE_RE = /^<\s*(?:[+-]?Infinity|NaN)$/i;
const SCALAR_NUMBER_RE = new RegExp(`^${NUMBER_PATTERN}$`, 'i');
const NON_FINITE_SCALAR_RE = /^(?:[+-]?Infinity|NaN)$/i;

const ERR_ANGLE_RANGE = 'Góc khóa <θ phải hữu hạn và trong khoảng [-3600°, 3600°].';
const ERR_DDE_RANGE = 'Khoảng cách trực tiếp phải > 1e-7 và ≤ 1.000.000 mm.';
const ERR_DDE_DIRECTION = 'Di chuyển con trỏ hoặc khóa góc <θ trước khi nhập khoảng cách trực tiếp.';
const ERR_DDE_BOUNDS = 'Kết quả khoảng cách trực tiếp vượt giới hạn ±1.000.000 mm.';
const ERR_DDE_NOT_SCALAR = 'Khoảng cách trực tiếp phải là số dương hữu hạn (không chứa dấu phẩy, @ hoặc <).';

export type AngleLockResult =
  | { angleDeg: number; unit: Point2D }
  | { error: string };

export type DirectDistanceResult =
  | { ok: true; point: Point2D; distance: number }
  | { ok: false; error: string; reason?: 'not-scalar' | 'invalid-distance' | 'missing-direction' | 'out-of-bounds' };

export type CanonicalAliasAction =
  | 'erase'
  | 'copy'
  | 'matchprop'
  | 'layiso'
  | 'layuniso'
  | 'layoff'
  | 'layon'
  | 'properties'
  | 'osnap-settings'
  | 'zoom-extents';

export interface SpacebarContext {
  idleInSelect: boolean;
  modalOpen: boolean;
  inputText: string;
  activeTool: string;
  pointCount: number;
  hotGripActive: boolean;
  lastRepeatableCommand: string | null;
}

export type SpacebarAction =
  | 'ignore'
  | 'submit-token'
  | 'finish-path'
  | 'cancel-tool'
  | 'repeat-last';

const CANONICAL_ALIAS_MAP: Readonly<Record<string, CanonicalAliasAction>> = {
  E: 'erase',
  ERASE: 'erase',
  CP: 'copy',
  CO: 'copy',
  COPY: 'copy',
  MA: 'matchprop',
  MATCHPROP: 'matchprop',
  LAYISO: 'layiso',
  LAYUNISO: 'layuniso',
  LAYOFF: 'layoff',
  LAYON: 'layon',
  PR: 'properties',
  CH: 'properties',
  MO: 'properties',
  PROPERTIES: 'properties',
  OS: 'osnap-settings',
  OSNAP: 'osnap-settings',
  DSETTINGS: 'osnap-settings',
  Z: 'zoom-extents',
  ZOOM: 'zoom-extents',
  ZE: 'zoom-extents',
};

function normalizeAngleDeg(deg: number): number {
  const mod = ((deg % 360) + 360) % 360;
  return mod >= 360 || Object.is(mod, -0) ? 0 : mod;
}

function clampCoord(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-COORD_LIMIT, Math.min(COORD_LIMIT, value));
}

function isWithinCoordLimit(p: Point2D): boolean {
  return (
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    Math.abs(p.x) <= COORD_LIMIT &&
    Math.abs(p.y) <= COORD_LIMIT
  );
}

/**
 * Parses directional `<θ` angle lock tokens (degrees in [-3600, 3600]).
 * Returns `{ angleDeg, unit }`, `{ error }` if out-of-range/non-finite, or `null` if not `<...` syntax.
 */
export function parseAngleLock(text: string): AngleLockResult | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('<')) return null;
  if (ANGLE_LOCK_NON_FINITE_RE.test(trimmed)) {
    return { error: ERR_ANGLE_RANGE };
  }
  const match = trimmed.match(ANGLE_LOCK_RE);
  if (!match) return null;

  const rawDeg = Number(match[1]);
  if (!Number.isFinite(rawDeg) || Math.abs(rawDeg) > MAX_ANGLE_DEG) {
    return { error: ERR_ANGLE_RANGE };
  }

  const angleDeg = normalizeAngleDeg(rawDeg);
  const rad = (angleDeg * Math.PI) / 180;
  return {
    angleDeg,
    unit: { x: Math.cos(rad), y: Math.sin(rad) },
  };
}

/**
 * Projects `cursor` onto the infinite line through `basePoint` along `(cos θ, sin θ)`,
 * clamping along the ray so coordinates remain finite and within `±1e6 mm`.
 */
export function projectOntoAngleLock(basePoint: Point2D, cursor: Point2D, angleDeg: number): Point2D {
  const safeBase: Point2D = { x: clampCoord(basePoint.x), y: clampCoord(basePoint.y) };
  if (!Number.isFinite(cursor.x) || !Number.isFinite(cursor.y) || !Number.isFinite(angleDeg)) {
    return safeBase;
  }

  const rad = (normalizeAngleDeg(angleDeg) * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const tRaw = (cursor.x - safeBase.x) * ux + (cursor.y - safeBase.y) * uy;

  let tMin = -Infinity;
  let tMax = Infinity;

  if (Math.abs(ux) > ANG_TOL) {
    const tx1 = (-COORD_LIMIT - safeBase.x) / ux;
    const tx2 = (COORD_LIMIT - safeBase.x) / ux;
    tMin = Math.max(tMin, Math.min(tx1, tx2));
    tMax = Math.min(tMax, Math.max(tx1, tx2));
  }
  if (Math.abs(uy) > ANG_TOL) {
    const ty1 = (-COORD_LIMIT - safeBase.y) / uy;
    const ty2 = (COORD_LIMIT - safeBase.y) / uy;
    tMin = Math.max(tMin, Math.min(ty1, ty2));
    tMax = Math.min(tMax, Math.max(ty1, ty2));
  }

  const t = Math.max(tMin, Math.min(tMax, tRaw));
  return {
    x: clampCoord(safeBase.x + t * ux),
    y: clampCoord(safeBase.y + t * uy),
  };
}

/**
 * Checks whether `text` is a scalar numeric token suitable for Direct Distance Entry
 * (no `,`, `@`, or `<` delimiters).
 */
export function isDirectDistanceToken(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || /[,@<]/.test(trimmed)) return false;
  return SCALAR_NUMBER_RE.test(trimmed) || NON_FINITE_SCALAR_RE.test(trimmed);
}

/**
 * Resolves Direct Distance Entry (`d`) from `basePoint` along either an active `<θ` angle lock
 * or the constrained cursor direction vector `directionTarget - basePoint`.
 */
export function resolveDirectDistance(
  text: string,
  basePoint: Point2D,
  directionTarget: Point2D | null,
  angleLockDeg?: number | null,
): DirectDistanceResult {
  const trimmed = text.trim();
  if (!isDirectDistanceToken(trimmed)) {
    return { ok: false, error: ERR_DDE_NOT_SCALAR, reason: 'not-scalar' };
  }

  const distance = Number(trimmed);
  if (!Number.isFinite(distance) || distance <= EPS || distance > COORD_LIMIT) {
    return { ok: false, error: ERR_DDE_RANGE, reason: 'invalid-distance' };
  }

  if (!isWithinCoordLimit(basePoint)) {
    return { ok: false, error: ERR_DDE_BOUNDS, reason: 'out-of-bounds' };
  }

  let ux: number;
  let uy: number;

  if (angleLockDeg != null) {
    if (!Number.isFinite(angleLockDeg)) {
      return { ok: false, error: ERR_ANGLE_RANGE, reason: 'missing-direction' };
    }
    const rad = (normalizeAngleDeg(angleLockDeg) * Math.PI) / 180;
    ux = Math.cos(rad);
    uy = Math.sin(rad);
  } else {
    if (!directionTarget || !Number.isFinite(directionTarget.x) || !Number.isFinite(directionTarget.y)) {
      return { ok: false, error: ERR_DDE_DIRECTION, reason: 'missing-direction' };
    }
    const dx = directionTarget.x - basePoint.x;
    const dy = directionTarget.y - basePoint.y;
    const len = Math.hypot(dx, dy);
    if (!Number.isFinite(len) || len <= EPS) {
      return { ok: false, error: ERR_DDE_DIRECTION, reason: 'missing-direction' };
    }
    ux = dx / len;
    uy = dy / len;
  }

  const point: Point2D = {
    x: basePoint.x + distance * ux,
    y: basePoint.y + distance * uy,
  };

  if (!isWithinCoordLimit(point)) {
    return { ok: false, error: ERR_DDE_BOUNDS, reason: 'out-of-bounds' };
  }

  return { ok: true, point, distance };
}

/**
 * Resolves Pack 1 canonical command-line aliases (case-insensitive).
 */
export function resolveCanonicalAlias(raw: string): CanonicalAliasAction | null {
  const key = raw.trim().toUpperCase();
  if (!key) return null;
  return CANONICAL_ALIAS_MAP[key] ?? null;
}

export const resolveCommandAlias = resolveCanonicalAlias;

/**
 * Classifies Spacebar behavior across modal, active prompt, hot grip, and idle select states.
 */
export function classifySpacebarAction(context: SpacebarContext): SpacebarAction {
  if (context.modalOpen) return 'ignore';
  if (context.inputText.trim().length > 0) return 'submit-token';
  if (context.hotGripActive) return 'ignore';

  const tool = context.activeTool.toLowerCase();
  if (tool !== 'select') {
    if ((tool === 'line' || tool === 'polyline') && context.pointCount >= 2) {
      return 'finish-path';
    }
    return 'cancel-tool';
  }

  if (
    context.idleInSelect &&
    context.lastRepeatableCommand !== null &&
    context.lastRepeatableCommand.trim().length > 0
  ) {
    return 'repeat-last';
  }

  return 'ignore';
}
