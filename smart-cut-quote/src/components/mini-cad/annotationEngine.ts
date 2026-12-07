/**
 * 2D Shop-Drawing Annotation Engine (Clean-Room TypeScript)
 *
 * Contracts (`CAD-ANNOTATE-BLOCKS-PLOT-B01`):
 * - #21 F-TEXT-MTEXT-UNICODE (`TEXT` / `DT`, `MTEXT` / `MT` / `T`)
 * - #22 F-DIMENSIONS-2D (`DIMLINEAR` / `DLI`, `DIMALIGNED` / `DAL`, `DIMRADIUS` / `DRA`,
 *   `DIMDIAMETER` / `DDI`, `DIMANGULAR` / `DAN`, `DIMORDINATE` / `DOR`, `ISO-25`)
 * - #23 F-MLEADER-CALLOUT (`MLEADER` / `MLD`)
 *
 * Explicit tolerances:
 * - ANNOTATION_EPS = 1e-7 mm
 * - ANNOTATION_COORD_LIMIT = 1e6 mm (±1,000,000 mm)
 * - ANG_TOL = 1e-9 rad
 */

import type { BoundingBox, Point2D } from '../../lib/dxf-editor/types';
import { ANG_TOL, GEOM_EPS, normalizeAngle } from './bulgeGeometry';
import type {
  CncIntent,
  DimensionCadEntity,
  MLeaderCadEntity,
  MTextCadEntity,
  TextCadEntity,
} from './cadEntities';

export const ANNOTATION_EPS = GEOM_EPS; // 1e-7 mm
export const ANNOTATION_COORD_LIMIT = 1e6; // ±1,000,000 mm
export const TEXT_MIN_HEIGHT = 0.1;
export const TEXT_MAX_HEIGHT = 1e5;
export const MTEXT_MIN_WIDTH = 1;
export const DEFAULT_ISO25_TEXT_HEIGHT = 2.5;
export const DEFAULT_ISO25_ARROW_SIZE = 2.5;
export const DEFAULT_ISO25_EXT_OFFSET = 1.25;
export const DEFAULT_ISO25_EXT_EXTEND = 1.25;
export const DEFAULT_ISO25_TEXT_GAP = 0.75;

const EPS = ANNOTATION_EPS;
const COORD_LIMIT = ANNOTATION_COORD_LIMIT;
const TAU = 2 * Math.PI;
const CHAR_WIDTH_RATIO = 0.62;
const DEFAULT_LINE_SPACING = 1.35;

export type TextJustification = 'left' | 'center' | 'right' | 'middle';
export type DimensionKind = DimensionCadEntity['kind'];
export type LinearDimensionAxis = 'auto' | 'horizontal' | 'vertical';
export type OrdinateDimensionAxis = 'auto' | 'x' | 'y';

export interface CreateTextParams {
  id?: string;
  position: Point2D;
  text: string;
  height: number;
  rotationDeg?: number;
  justification?: TextJustification;
  hAlign?: 'left' | 'center' | 'right';
  vAlign?: 'baseline' | 'bottom' | 'middle' | 'top';
  style?: string;
  layer?: string;
  color?: string;
  lineType?: string;
  lineWeight?: string;
  visible?: boolean;
  locked?: boolean;
}

export interface CreateMTextParams {
  id?: string;
  position: Point2D;
  text: string;
  height: number;
  width: number;
  rotationDeg?: number;
  justification?: TextJustification;
  attachment?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  lineSpacing?: number;
  style?: string;
  layer?: string;
  color?: string;
  lineType?: string;
  lineWeight?: string;
  visible?: boolean;
  locked?: boolean;
}

export interface TextEntityUpdatePatch {
  text?: string;
  height?: number;
  rotationDeg?: number;
  rotation?: number;
  justification?: TextJustification;
  hAlign?: 'left' | 'center' | 'right';
  vAlign?: 'baseline' | 'bottom' | 'middle' | 'top';
  attachment?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  width?: number;
  lineSpacing?: number;
  position?: Point2D;
  layer?: string;
  color?: string;
  style?: string;
  lineType?: string;
  lineWeight?: string;
  visible?: boolean;
  locked?: boolean;
}

export interface CreateDimension2DParams {
  id?: string;
  kind: DimensionKind;
  defPoint1?: Point2D;
  defPoint2?: Point2D;
  defPoint3?: Point2D;
  textPosition: Point2D;
  textOverride?: string;
  /** Optional explicit linear axis for `linear` (`DLI`). */
  linearAxis?: LinearDimensionAxis;
  /** Optional explicit datum axis for `ordinate` (`DOR`). */
  ordinateAxis?: OrdinateDimensionAxis;
  /** Optional datum origin for `ordinate` (`DOR`); defaults to WCS `(0, 0)`. */
  datumOrigin?: Point2D;
  /** Convenience geometry inputs for `radius` (`DRA`) & `diameter` (`DDI`). */
  center?: Point2D;
  radius?: number;
  /** Convenience two-line inputs for `angular` (`DAN`). */
  line1?: [Point2D, Point2D];
  line2?: [Point2D, Point2D];
  /** Convenience arc input for `angular` (`DAN`). */
  arc?: { center: Point2D; radius: number; startAngle: number; endAngle: number };
  /** Optional explicit rotation (radians) for linear / ordinate dimensions. */
  rotation?: number;
  style?: string;
  layer?: string;
  color?: string;
  lineType?: string;
  lineWeight?: string;
  visible?: boolean;
  locked?: boolean;
}

export interface DimensionGeometry {
  segments: Array<[Point2D, Point2D]>;
  arrows: Array<[Point2D, Point2D, Point2D]>;
  labelText: string;
  labelPosition: Point2D;
  labelAngleRad: number;
  textHeight: number;
  bounds: BoundingBox;
  measurement: number;
}

export interface CreateMLeaderParams {
  id?: string;
  arrowTip: Point2D;
  landingPoint: Point2D;
  text: string;
  height?: number;
  arrowSize?: number;
  landingLength?: number;
  layer?: string;
  color?: string;
  lineType?: string;
  lineWeight?: string;
  visible?: boolean;
  locked?: boolean;
}

export interface MLeaderGeometry {
  arrowTip: Point2D;
  landingPoint: Point2D;
  shelfEnd: Point2D;
  direction: 1 | -1;
  segments: Array<[Point2D, Point2D]>;
  arrow: [Point2D, Point2D, Point2D];
  textAnchor: Point2D;
  textAlign: 'left' | 'right';
  lines: string[];
  textHeight: number;
  bounds: BoundingBox;
}

export interface Canvas2DTextLikeContext {
  save?: () => void;
  restore?: () => void;
  translate?: (x: number, y: number) => void;
  rotate?: (angle: number) => void;
  scale?: (x: number, y: number) => void;
  fillText?: (text: string, x: number, y: number) => void;
  beginPath?: () => void;
  moveTo?: (x: number, y: number) => void;
  lineTo?: (x: number, y: number) => void;
  closePath?: () => void;
  fill?: () => void;
  stroke?: () => void;
  font?: string;
  fillStyle?: string;
  textAlign?: string;
  textBaseline?: string;
}

export interface DrawCadTextOptions {
  text: string;
  position: Point2D;
  height: number;
  rotationRad?: number;
  color?: string;
  align?: 'left' | 'center' | 'right';
  baseline?: 'top' | 'middle' | 'alphabetic' | 'bottom';
  lineSpacing?: number;
  maxWidth?: number;
  /** Set true when rendering inside a Y-up Konva Stage (`scaleY < 0`). Defaults to true. */
  flipY?: boolean;
  fontFamily?: string;
}

// ============================================================================
// Internal Validation & Math Helpers
// ============================================================================

function makeId(explicitId?: string): string {
  if (explicitId && explicitId.trim().length > 0) {
    return explicitId;
  }
  return crypto.randomUUID();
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
  return { x: p.x, y: p.y };
}

function assertValidTextContent(text: unknown, label = 'Nội dung chữ'): string {
  if (typeof text !== 'string' || text.trim().length === 0) {
    throw new Error(`${label} không được để trống hoặc chỉ chứa khoảng trắng.`);
  }
  return text;
}

function assertValidTextHeight(height: number): number {
  if (!Number.isFinite(height) || height < TEXT_MIN_HEIGHT || height > TEXT_MAX_HEIGHT) {
    throw new Error(
      `Chiều cao chữ (Height) phải hữu hạn và nằm trong khoảng [${TEXT_MIN_HEIGHT}, 100.000] mm.`
    );
  }
  return height;
}

function assertValidMTextWidth(width: number): number {
  if (!Number.isFinite(width) || width <= MTEXT_MIN_WIDTH || width > COORD_LIMIT) {
    throw new Error(
      `Chiều rộng khung MTEXT (Width) phải lớn hơn ${MTEXT_MIN_WIDTH} mm và <= 1.000.000 mm.`
    );
  }
  return width;
}

function assertValidRotationDeg(rotationDeg: number): number {
  if (!Number.isFinite(rotationDeg)) {
    throw new Error('Góc xoay chữ (Rotation) phải là số hữu hạn.');
  }
  return rotationDeg;
}

function assertValidJustification(justification: TextJustification): TextJustification {
  if (
    justification !== 'left' &&
    justification !== 'center' &&
    justification !== 'right' &&
    justification !== 'middle'
  ) {
    throw new Error(`Kiểu căn lề (Justification) không hợp lệ: ${String(justification)}.`);
  }
  return justification;
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function cleanSignedZero(value: number): number {
  return Math.abs(value) < 1e-12 ? 0 : value;
}

function clampPrecision(precision: number | undefined, fallback: number): number {
  if (precision === undefined || !Number.isFinite(precision)) return fallback;
  return Math.max(0, Math.min(6, Math.round(precision)));
}

function formatMetricNumber(value: number, precision: number): string {
  const safe = cleanSignedZero(value);
  const formatted = safe.toFixed(precision);
  return formatted === '-0' || /^-0\.0+$/.test(formatted) ? formatted.slice(1) : formatted;
}

function readableTextAngle(angleRad: number): number {
  let a = ((angleRad + Math.PI) % TAU + TAU) % TAU - Math.PI;
  if (a > Math.PI / 2 + ANG_TOL) {
    a -= Math.PI;
  } else if (a <= -Math.PI / 2 + ANG_TOL) {
    a += Math.PI;
  }
  return cleanSignedZero(a);
}

function buildArrowTriangle(
  tip: Point2D,
  pointingDir: Point2D,
  arrowSize: number
): [Point2D, Point2D, Point2D] {
  const len = Math.hypot(pointingDir.x, pointingDir.y);
  const ux = len > EPS ? pointingDir.x / len : 1;
  const uy = len > EPS ? pointingDir.y / len : 0;
  const nx = -uy;
  const ny = ux;
  const halfWidth = arrowSize * 0.28;
  const baseX = tip.x - ux * arrowSize;
  const baseY = tip.y - uy * arrowSize;
  return [
    { x: tip.x, y: tip.y },
    { x: baseX + nx * halfWidth, y: baseY + ny * halfWidth },
    { x: baseX - nx * halfWidth, y: baseY - ny * halfWidth },
  ];
}

function expandBoundsWithPoint(bounds: BoundingBox, p: Point2D): void {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
  if (p.x < bounds.minX) bounds.minX = p.x;
  if (p.x > bounds.maxX) bounds.maxX = p.x;
  if (p.y < bounds.minY) bounds.minY = p.y;
  if (p.y > bounds.maxY) bounds.maxY = p.y;
}

function emptyBounds(): BoundingBox {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

function rotatedBoxCorners(
  origin: Point2D,
  rotationRad: number,
  x0: number,
  x1: number,
  y0: number,
  y1: number
): [Point2D, Point2D, Point2D, Point2D] {
  const c = Math.cos(rotationRad);
  const s = Math.sin(rotationRad);
  const mapPt = (lx: number, ly: number): Point2D => ({
    x: origin.x + lx * c - ly * s,
    y: origin.y + lx * s + ly * c,
  });
  return [mapPt(x0, y0), mapPt(x1, y0), mapPt(x1, y1), mapPt(x0, y1)];
}

function justificationToTextAlign(justification: TextJustification): {
  hAlign: 'left' | 'center' | 'right';
  vAlign: 'baseline' | 'bottom' | 'middle' | 'top';
} {
  switch (justification) {
    case 'center':
      return { hAlign: 'center', vAlign: 'baseline' };
    case 'right':
      return { hAlign: 'right', vAlign: 'baseline' };
    case 'middle':
      return { hAlign: 'center', vAlign: 'middle' };
    case 'left':
    default:
      return { hAlign: 'left', vAlign: 'baseline' };
  }
}

function justificationToMTextAttachment(
  justification: TextJustification
): 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 {
  switch (justification) {
    case 'center':
      return 2;
    case 'right':
      return 3;
    case 'middle':
      return 5;
    case 'left':
    default:
      return 1;
  }
}

function pointToSegmentDist(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > EPS * EPS ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

// ============================================================================
// #21 F-TEXT-MTEXT-UNICODE — Unicode Vietnamese TEXT & MTEXT
// ============================================================================

/**
 * Resolves CNC layer semantics for TEXT / MTEXT annotations:
 * - Any layer name containing `ETCH` (case-insensitive, e.g. `ETCH`, `LASER_ETCH`) -> `'etch'` (`[ETCH-MARK]`)
 * - All other layers (e.g. `NOTE`, `DIM`, `0`) -> `'non-cut'` (`[NON-CUT]`)
 */
export function resolveTextCncIntent(layerName: string): CncIntent {
  return layerName.trim().toUpperCase().includes('ETCH') ? 'etch' : 'non-cut';
}

/**
 * Maps stored `TEXT` (`hAlign`/`vAlign`) or `MTEXT` (`attachment`) back to a
 * simplified 4-way UI justification (`'left' | 'center' | 'right' | 'middle'`).
 */
export function resolveTextJustification(entity: TextCadEntity | MTextCadEntity): TextJustification {
  if (entity.type === 'TEXT') {
    if (entity.vAlign === 'middle' && (entity.hAlign === 'center' || !entity.hAlign)) {
      return 'middle';
    }
    return entity.hAlign ?? 'left';
  }
  const att = entity.attachment ?? 1;
  if (att === 5) return 'middle';
  const col = (att - 1) % 3;
  if (col === 1) return 'center';
  if (col === 2) return 'right';
  return 'left';
}

/**
 * Wraps UTF-8 / Vietnamese paragraph text inside an MTEXT box width (mm).
 * Preserves explicit line breaks (`\n`) and Unicode grapheme characters.
 */
export function wrapMTextLines(text: string, width: number, height: number): string[] {
  const normalized = text.replace(/\r\n/g, '\n');
  const rawParagraphs = normalized.split('\n');
  const charWidth = Math.max(EPS, height * CHAR_WIDTH_RATIO);
  const maxCharsPerLine = Math.max(1, Math.floor(width / charWidth));
  const out: string[] = [];

  for (const para of rawParagraphs) {
    if (para.length === 0) {
      out.push('');
      continue;
    }
    const words = para.split(/\s+/).filter((w) => w.length > 0);
    if (words.length === 0) {
      out.push(para);
      continue;
    }
    let current = '';
    for (const word of words) {
      const wordChars = Array.from(word);
      if (current.length === 0) {
        if (wordChars.length <= maxCharsPerLine) {
          current = word;
        } else {
          for (let i = 0; i < wordChars.length; i += maxCharsPerLine) {
            const slice = wordChars.slice(i, i + maxCharsPerLine).join('');
            if (i + maxCharsPerLine < wordChars.length) {
              out.push(slice);
            } else {
              current = slice;
            }
          }
        }
      } else if (Array.from(current).length + 1 + wordChars.length <= maxCharsPerLine) {
        current = `${current} ${word}`;
      } else {
        out.push(current);
        if (wordChars.length <= maxCharsPerLine) {
          current = word;
        } else {
          current = '';
          for (let i = 0; i < wordChars.length; i += maxCharsPerLine) {
            const slice = wordChars.slice(i, i + maxCharsPerLine).join('');
            if (i + maxCharsPerLine < wordChars.length) {
              out.push(slice);
            } else {
              current = slice;
            }
          }
        }
      }
    }
    if (current.length > 0) {
      out.push(current);
    }
  }

  return out.length > 0 ? out : [text];
}

/**
 * Creates a validated single-line Unicode `TextCadEntity` (`TEXT` / `DT`).
 */
export function createTextEntity(params: CreateTextParams): TextCadEntity {
  const position = assertPoint(params.position, 'Vị trí đặt TEXT');
  const text = assertValidTextContent(params.text, 'Nội dung TEXT');
  const height = assertValidTextHeight(params.height);
  const rotationDeg = assertValidRotationDeg(params.rotationDeg ?? 0);
  const justification = assertValidJustification(params.justification ?? 'left');
  const mappedAlign = justificationToTextAlign(justification);
  const layer = params.layer && params.layer.trim().length > 0 ? params.layer : 'NOTE';

  const entity: TextCadEntity = {
    id: makeId(params.id),
    type: 'TEXT',
    position,
    text,
    height,
    rotation: cleanSignedZero((rotationDeg * Math.PI) / 180),
    hAlign: params.hAlign ?? mappedAlign.hAlign,
    vAlign: params.vAlign ?? mappedAlign.vAlign,
    style: params.style ?? 'Standard',
    layer,
    color: params.color ?? 'ByLayer',
    visible: params.visible ?? true,
    locked: params.locked ?? false,
    cncIntent: resolveTextCncIntent(layer),
  };
  if (params.lineType !== undefined) entity.lineType = params.lineType;
  if (params.lineWeight !== undefined) entity.lineWeight = params.lineWeight;
  return entity;
}

/**
 * Creates a validated multi-line paragraph Unicode `MTextCadEntity` (`MTEXT` / `MT` / `T`).
 */
export function createMTextEntity(params: CreateMTextParams): MTextCadEntity {
  const position = assertPoint(params.position, 'Vị trí đặt MTEXT');
  const text = assertValidTextContent(params.text, 'Nội dung MTEXT');
  const height = assertValidTextHeight(params.height);
  const width = assertValidMTextWidth(params.width);
  const rotationDeg = assertValidRotationDeg(params.rotationDeg ?? 0);
  const justification = assertValidJustification(params.justification ?? 'left');
  const lineSpacing = params.lineSpacing ?? DEFAULT_LINE_SPACING;
  if (!Number.isFinite(lineSpacing) || lineSpacing <= 0.5 || lineSpacing > 5) {
    throw new Error('Hệ số giãn dòng MTEXT (lineSpacing) phải nằm trong khoảng (0.5, 5].');
  }
  const layer = params.layer && params.layer.trim().length > 0 ? params.layer : 'NOTE';

  const entity: MTextCadEntity = {
    id: makeId(params.id),
    type: 'MTEXT',
    position,
    text,
    height,
    width,
    rotation: cleanSignedZero((rotationDeg * Math.PI) / 180),
    attachment: params.attachment ?? justificationToMTextAttachment(justification),
    lineSpacing,
    style: params.style ?? 'Standard',
    layer,
    color: params.color ?? 'ByLayer',
    visible: params.visible ?? true,
    locked: params.locked ?? false,
    cncIntent: resolveTextCncIntent(layer),
  };
  if (params.lineType !== undefined) entity.lineType = params.lineType;
  if (params.lineWeight !== undefined) entity.lineWeight = params.lineWeight;
  return entity;
}

/**
 * Immutably updates an existing `TEXT` or `MTEXT` entity with full validation
 * and automatic `cncIntent` recomputation whenever `layer` changes.
 */
export function updateTextEntityContent<T extends TextCadEntity | MTextCadEntity>(
  entity: T,
  patch: TextEntityUpdatePatch
): T {
  const nextText =
    patch.text !== undefined
      ? assertValidTextContent(patch.text, `Nội dung ${entity.type}`)
      : assertValidTextContent(entity.text, `Nội dung ${entity.type}`);
  const nextHeight =
    patch.height !== undefined ? assertValidTextHeight(patch.height) : entity.height;
  const nextPosition =
    patch.position !== undefined
      ? assertPoint(patch.position, `Vị trí ${entity.type}`)
      : { x: entity.position.x, y: entity.position.y };

  let nextRotation = entity.rotation;
  if (patch.rotationDeg !== undefined) {
    nextRotation = cleanSignedZero((assertValidRotationDeg(patch.rotationDeg) * Math.PI) / 180);
  } else if (patch.rotation !== undefined) {
    if (!Number.isFinite(patch.rotation)) {
      throw new Error('Góc xoay chữ (Rotation) phải là số hữu hạn.');
    }
    nextRotation = cleanSignedZero(patch.rotation);
  }

  const nextLayer =
    patch.layer !== undefined && patch.layer.trim().length > 0 ? patch.layer : entity.layer;
  const nextCncIntent = resolveTextCncIntent(nextLayer);

  if (entity.type === 'TEXT') {
    let hAlign = entity.hAlign ?? 'left';
    let vAlign = entity.vAlign ?? 'baseline';
    if (patch.justification !== undefined) {
      const mapped = justificationToTextAlign(assertValidJustification(patch.justification));
      hAlign = mapped.hAlign;
      vAlign = mapped.vAlign;
    }
    if (patch.hAlign !== undefined) hAlign = patch.hAlign;
    if (patch.vAlign !== undefined) vAlign = patch.vAlign;

    const updated: TextCadEntity = {
      ...entity,
      position: nextPosition,
      text: nextText,
      height: nextHeight,
      rotation: nextRotation,
      hAlign,
      vAlign,
      layer: nextLayer,
      color: patch.color ?? entity.color,
      style: patch.style ?? entity.style,
      visible: patch.visible ?? entity.visible,
      locked: patch.locked ?? entity.locked,
      cncIntent: nextCncIntent,
    };
    if (patch.lineType !== undefined) updated.lineType = patch.lineType;
    if (patch.lineWeight !== undefined) updated.lineWeight = patch.lineWeight;
    return updated as T;
  }

  const nextWidth =
    patch.width !== undefined ? assertValidMTextWidth(patch.width) : assertValidMTextWidth(entity.width);
  const nextLineSpacing = patch.lineSpacing ?? entity.lineSpacing ?? DEFAULT_LINE_SPACING;
  if (!Number.isFinite(nextLineSpacing) || nextLineSpacing <= 0.5 || nextLineSpacing > 5) {
    throw new Error('Hệ số giãn dòng MTEXT (lineSpacing) phải nằm trong khoảng (0.5, 5].');
  }

  let attachment = entity.attachment ?? 1;
  if (patch.justification !== undefined) {
    attachment = justificationToMTextAttachment(assertValidJustification(patch.justification));
  }
  if (patch.attachment !== undefined) {
    attachment = patch.attachment;
  }

  const updated: MTextCadEntity = {
    ...entity,
    position: nextPosition,
    text: nextText,
    height: nextHeight,
    width: nextWidth,
    rotation: nextRotation,
    attachment,
    lineSpacing: nextLineSpacing,
    layer: nextLayer,
    color: patch.color ?? entity.color,
    style: patch.style ?? entity.style,
    visible: patch.visible ?? entity.visible,
    locked: patch.locked ?? entity.locked,
    cncIntent: nextCncIntent,
  };
  if (patch.lineType !== undefined) updated.lineType = patch.lineType;
  if (patch.lineWeight !== undefined) updated.lineWeight = patch.lineWeight;
  return updated as T;
}

/**
 * Returns the 4 world-space corners of the oriented bounding rectangle of a `TEXT` or `MTEXT`.
 */
export function getTextBoundingCorners(
  entity: TextCadEntity | MTextCadEntity
): [Point2D, Point2D, Point2D, Point2D] {
  const h = Math.max(TEXT_MIN_HEIGHT, entity.height);
  const rot = Number.isFinite(entity.rotation) ? entity.rotation : 0;

  if (entity.type === 'TEXT') {
    const lines = entity.text.replace(/\r\n/g, '\n').split('\n');
    const maxChars = Math.max(1, ...lines.map((l) => Array.from(l).length));
    const boxW = Math.max(h * CHAR_WIDTH_RATIO, maxChars * h * CHAR_WIDTH_RATIO);
    const linePitch = h * DEFAULT_LINE_SPACING;
    const boxH = h + Math.max(0, lines.length - 1) * linePitch;

    let x0 = 0;
    let x1 = boxW;
    if (entity.hAlign === 'center') {
      x0 = -boxW / 2;
      x1 = boxW / 2;
    } else if (entity.hAlign === 'right') {
      x0 = -boxW;
      x1 = 0;
    }

    let y0 = -0.2 * h;
    let y1 = boxH;
    if (entity.vAlign === 'top') {
      y0 = -boxH;
      y1 = 0;
    } else if (entity.vAlign === 'middle') {
      y0 = -boxH / 2;
      y1 = boxH / 2;
    } else if (entity.vAlign === 'bottom') {
      y0 = 0;
      y1 = boxH;
    }

    return rotatedBoxCorners(entity.position, rot, x0, x1, y0, y1);
  }

  const lines = wrapMTextLines(entity.text, entity.width, h);
  const spacing = entity.lineSpacing ?? DEFAULT_LINE_SPACING;
  const boxW = Math.max(entity.width, h * CHAR_WIDTH_RATIO);
  const boxH = h + Math.max(0, lines.length - 1) * h * spacing;

  const att = entity.attachment ?? 1;
  const col = (att - 1) % 3; // 0=left, 1=center, 2=right
  const row = Math.floor((att - 1) / 3); // 0=top, 1=middle, 2=bottom

  const x0 = col === 0 ? 0 : col === 1 ? -boxW / 2 : -boxW;
  const x1 = x0 + boxW;
  const y0 = row === 0 ? -boxH : row === 1 ? -boxH / 2 : 0;
  const y1 = y0 + boxH;

  return rotatedBoxCorners(entity.position, rot, x0, x1, y0, y1);
}

/**
 * Computes the world-space axis-aligned `BoundingBox` for a `TEXT` or `MTEXT` entity
 * (for hit-testing, selection boxes, camera fit, and PDF plot layout).
 */
export function computeTextBoundingBox(entity: TextCadEntity | MTextCadEntity): BoundingBox {
  const corners = getTextBoundingCorners(entity);
  const bounds = emptyBounds();
  for (const c of corners) {
    expandBoundsWithPoint(bounds, c);
  }
  return bounds;
}

/**
 * Distance from a world-space point to the oriented bounding rectangle of a `TEXT` or `MTEXT` entity.
 * Returns `0` when the point lies inside the text box.
 */
export function pointToTextDistance(point: Point2D, entity: TextCadEntity | MTextCadEntity): number {
  const corners = getTextBoundingCorners(entity);
  // Check interior via signed cross products on CCW corners [c0, c1, c2, c3].
  let inside = true;
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    const cross = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
    if (cross < -EPS) {
      inside = false;
      break;
    }
  }
  if (inside) return 0;

  let minD = Infinity;
  for (let i = 0; i < 4; i++) {
    const d = pointToSegmentDist(point, corners[i], corners[(i + 1) % 4]);
    if (d < minD) minD = d;
  }
  return minD;
}

// ============================================================================
// #22 F-DIMENSIONS-2D — Metric ISO-25 2D Dimensions
// ============================================================================

function inferLinearRotation(p1: Point2D, p2: Point2D, textPosition: Point2D): number {
  const dx = Math.abs(p2.x - p1.x);
  const dy = Math.abs(p2.y - p1.y);
  if (dx <= EPS && dy > EPS) return Math.PI / 2;
  if (dy <= EPS && dx > EPS) return 0;

  const minX = Math.min(p1.x, p2.x);
  const maxX = Math.max(p1.x, p2.x);
  const minY = Math.min(p1.y, p2.y);
  const maxY = Math.max(p1.y, p2.y);

  const outY = textPosition.y > maxY ? textPosition.y - maxY : textPosition.y < minY ? minY - textPosition.y : 0;
  const outX = textPosition.x > maxX ? textPosition.x - maxX : textPosition.x < minX ? minX - textPosition.x : 0;
  if (outY > outX + EPS) return 0;
  if (outX > outY + EPS) return Math.PI / 2;

  const midX = (p1.x + p2.x) / 2;
  const midY = (p1.y + p2.y) / 2;
  return Math.abs(textPosition.y - midY) >= Math.abs(textPosition.x - midX) ? 0 : Math.PI / 2;
}

function intersectTwoInfiniteLines(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D
): Point2D | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const la = Math.hypot(dax, day);
  const lb = Math.hypot(dbx, dby);
  if (la <= EPS || lb <= EPS) return null;

  const uax = dax / la;
  const uay = day / la;
  const ubx = dbx / lb;
  const uby = dby / lb;
  const det = uax * uby - uay * ubx;
  if (Math.abs(det) <= 1e-9) return null;

  const rx = b1.x - a1.x;
  const ry = b1.y - a1.y;
  const s = (rx * uby - ry * ubx) / det;
  const pt = { x: a1.x + s * uax, y: a1.y + s * uay };
  return isValidPoint(pt) ? pt : null;
}

function chooseLineRayForSector(
  vertex: Point2D,
  line: [Point2D, Point2D],
  textPosition: Point2D
): Point2D {
  const [p1, p2] = line;
  const d1 = dist(vertex, p1);
  const d2 = dist(vertex, p2);
  const baseDir =
    d1 >= d2
      ? { x: p1.x - vertex.x, y: p1.y - vertex.y }
      : { x: p2.x - vertex.x, y: p2.y - vertex.y };
  const len = Math.hypot(baseDir.x, baseDir.y);
  const ux = baseDir.x / len;
  const uy = baseDir.y / len;

  const tvx = textPosition.x - vertex.x;
  const tvy = textPosition.y - vertex.y;
  const dot = tvx * ux + tvy * uy;
  const sign = dot < -EPS ? -1 : 1;
  const sampleDist = Math.max(len, dist(vertex, textPosition), 10);
  return {
    x: vertex.x + sign * ux * sampleDist,
    y: vertex.y + sign * uy * sampleDist,
  };
}

/**
 * Creates a validated metric `ISO-25` 2D `DimensionCadEntity` (`#22 F-DIMENSIONS-2D`).
 * Always tagged `cncIntent: 'non-cut'` and placed on `layer` (default `'DIM'`).
 */
export function createDimension2D(params: CreateDimension2DParams): DimensionCadEntity {
  const textPosition = assertPoint(params.textPosition, 'Vị trí đặt nhãn DIMENSION');
  const layer = params.layer && params.layer.trim().length > 0 ? params.layer : 'DIM';
  const style = params.style ?? 'ISO-25';

  let defPoint1: Point2D;
  let defPoint2: Point2D | undefined;
  let defPoint3: Point2D | undefined;
  let measurement: number;
  let rotation: number | undefined = params.rotation;

  if (rotation !== undefined && !Number.isFinite(rotation)) {
    throw new Error('Góc xoay DIMENSION phải là số hữu hạn.');
  }

  switch (params.kind) {
    case 'linear': {
      defPoint1 = assertPoint(params.defPoint1, 'Điểm gốc 1 của DIMLINEAR');
      defPoint2 = assertPoint(params.defPoint2, 'Điểm gốc 2 của DIMLINEAR');
      if (dist(defPoint1, defPoint2) <= EPS) {
        throw new Error('Hai điểm đo DIMLINEAR không được trùng nhau (khoảng cách <= 1e-7 mm).');
      }
      if (params.linearAxis === 'horizontal') {
        rotation = 0;
      } else if (params.linearAxis === 'vertical') {
        rotation = Math.PI / 2;
      } else if (rotation === undefined) {
        rotation = inferLinearRotation(defPoint1, defPoint2, textPosition);
      }
      const ux = Math.cos(rotation);
      const uy = Math.sin(rotation);
      measurement = Math.abs((defPoint2.x - defPoint1.x) * ux + (defPoint2.y - defPoint1.y) * uy);
      if (measurement <= EPS) {
        throw new Error('Khoảng cách đo theo trục đã chọn của DIMLINEAR bằng 0.');
      }
      break;
    }

    case 'aligned': {
      defPoint1 = assertPoint(params.defPoint1, 'Điểm gốc 1 của DIMALIGNED');
      defPoint2 = assertPoint(params.defPoint2, 'Điểm gốc 2 của DIMALIGNED');
      measurement = dist(defPoint1, defPoint2);
      if (measurement <= EPS) {
        throw new Error('Hai điểm đo DIMALIGNED không được trùng nhau (khoảng cách <= 1e-7 mm).');
      }
      rotation = Math.atan2(defPoint2.y - defPoint1.y, defPoint2.x - defPoint1.x);
      break;
    }

    case 'radius': {
      if (params.center !== undefined && params.radius !== undefined) {
        const c = assertPoint(params.center, 'Tâm đường tròn/cung của DIMRADIUS');
        if (!Number.isFinite(params.radius) || params.radius <= EPS || params.radius > COORD_LIMIT) {
          throw new Error('Bán kính đo DIMRADIUS phải hữu hạn, > 1e-7 mm và <= 1.000.000 mm.');
        }
        const vx = textPosition.x - c.x;
        const vy = textPosition.y - c.y;
        const vLen = Math.hypot(vx, vy);
        const ux = vLen > EPS ? vx / vLen : 1;
        const uy = vLen > EPS ? vy / vLen : 0;
        defPoint1 = c;
        defPoint2 = assertPoint(
          { x: c.x + ux * params.radius, y: c.y + uy * params.radius },
          'Điểm vành DIMRADIUS'
        );
        measurement = params.radius;
      } else {
        defPoint1 = assertPoint(params.defPoint1, 'Tâm của DIMRADIUS');
        defPoint2 = assertPoint(params.defPoint2, 'Điểm trên cung/đường tròn của DIMRADIUS');
        measurement = dist(defPoint1, defPoint2);
        if (measurement <= EPS) {
          throw new Error('Bán kính đo DIMRADIUS phải lớn hơn 1e-7 mm.');
        }
      }
      break;
    }

    case 'diameter': {
      if (params.center !== undefined && params.radius !== undefined) {
        const c = assertPoint(params.center, 'Tâm đường tròn/cung của DIMDIAMETER');
        if (!Number.isFinite(params.radius) || params.radius <= EPS || params.radius > COORD_LIMIT) {
          throw new Error('Bán kính đường tròn của DIMDIAMETER phải hữu hạn và > 1e-7 mm.');
        }
        const vx = textPosition.x - c.x;
        const vy = textPosition.y - c.y;
        const vLen = Math.hypot(vx, vy);
        const ux = vLen > EPS ? vx / vLen : 1;
        const uy = vLen > EPS ? vy / vLen : 0;
        defPoint1 = assertPoint(
          { x: c.x - ux * params.radius, y: c.y - uy * params.radius },
          'Điểm đối xứng 1 của DIMDIAMETER'
        );
        defPoint2 = assertPoint(
          { x: c.x + ux * params.radius, y: c.y + uy * params.radius },
          'Điểm đối xứng 2 của DIMDIAMETER'
        );
        defPoint3 = c;
        measurement = 2 * params.radius;
      } else {
        const p1 = assertPoint(params.defPoint1, 'Điểm gốc 1 của DIMDIAMETER');
        const p2 = assertPoint(params.defPoint2, 'Điểm gốc 2 của DIMDIAMETER');
        const d = dist(p1, p2);
        if (d <= EPS) {
          throw new Error('Đường kính đo DIMDIAMETER phải lớn hơn 1e-7 mm.');
        }
        defPoint1 = p1;
        defPoint2 = p2;
        defPoint3 =
          params.defPoint3 !== undefined
            ? assertPoint(params.defPoint3, 'Tâm DIMDIAMETER')
            : { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        measurement = d;
      }
      break;
    }

    case 'angular': {
      if (params.arc) {
        const c = assertPoint(params.arc.center, 'Tâm cung DIMANGULAR');
        const r = params.arc.radius;
        if (!Number.isFinite(r) || r <= EPS || r > COORD_LIMIT) {
          throw new Error('Bán kính cung của DIMANGULAR phải > 1e-7 mm.');
        }
        if (!Number.isFinite(params.arc.startAngle) || !Number.isFinite(params.arc.endAngle)) {
          throw new Error('Góc bắt đầu/kết thúc cung của DIMANGULAR phải là số hữu hạn.');
        }
        const rawDiff = params.arc.endAngle - params.arc.startAngle;
        const sweep =
          Math.abs(rawDiff) >= TAU - ANG_TOL ? TAU : normalizeAngle(rawDiff);
        if (sweep <= ANG_TOL || sweep >= TAU - ANG_TOL) {
          throw new Error('Góc quét cung DIMANGULAR không hợp lệ (phải nằm trong (0°, 360°)).');
        }
        defPoint1 = c;
        defPoint2 = {
          x: c.x + r * Math.cos(params.arc.startAngle),
          y: c.y + r * Math.sin(params.arc.startAngle),
        };
        defPoint3 = {
          x: c.x + r * Math.cos(params.arc.startAngle + sweep),
          y: c.y + r * Math.sin(params.arc.startAngle + sweep),
        };
        measurement = (sweep * 180) / Math.PI;
      } else if (params.line1 && params.line2) {
        const a1 = assertPoint(params.line1[0], 'Đoạn thẳng 1 (P1) của DIMANGULAR');
        const a2 = assertPoint(params.line1[1], 'Đoạn thẳng 1 (P2) của DIMANGULAR');
        const b1 = assertPoint(params.line2[0], 'Đoạn thẳng 2 (P1) của DIMANGULAR');
        const b2 = assertPoint(params.line2[1], 'Đoạn thẳng 2 (P2) của DIMANGULAR');
        const vertex = intersectTwoInfiniteLines(a1, a2, b1, b2);
        if (!vertex) {
          throw new Error('Hai đoạn thẳng song song hoặc suy biến — không thể đo góc DIMANGULAR.');
        }
        const r1 = chooseLineRayForSector(vertex, [a1, a2], textPosition);
        const r2 = chooseLineRayForSector(vertex, [b1, b2], textPosition);
        const ang1 = normalizeAngle(Math.atan2(r1.y - vertex.y, r1.x - vertex.x));
        const ang2 = normalizeAngle(Math.atan2(r2.y - vertex.y, r2.x - vertex.x));
        const ccw12 = normalizeAngle(ang2 - ang1);
        const ccw21 = normalizeAngle(ang1 - ang2);
        if (ccw12 <= ANG_TOL || ccw21 <= ANG_TOL) {
          throw new Error('Hai tia đo góc DIMANGULAR trùng nhau.');
        }
        defPoint1 = vertex;
        if (ccw12 <= ccw21) {
          defPoint2 = r1;
          defPoint3 = r2;
          measurement = (ccw12 * 180) / Math.PI;
        } else {
          defPoint2 = r2;
          defPoint3 = r1;
          measurement = (ccw21 * 180) / Math.PI;
        }
      } else {
        defPoint1 = assertPoint(params.defPoint1, 'Đỉnh góc của DIMANGULAR');
        defPoint2 = assertPoint(params.defPoint2, 'Điểm tia 1 của DIMANGULAR');
        defPoint3 = assertPoint(params.defPoint3, 'Điểm tia 2 của DIMANGULAR');
        if (dist(defPoint1, defPoint2) <= EPS || dist(defPoint1, defPoint3) <= EPS) {
          throw new Error('Các điểm tia của DIMANGULAR không được trùng với đỉnh góc.');
        }
        const ang1 = normalizeAngle(Math.atan2(defPoint2.y - defPoint1.y, defPoint2.x - defPoint1.x));
        const ang2 = normalizeAngle(Math.atan2(defPoint3.y - defPoint1.y, defPoint3.x - defPoint1.x));
        const angT = normalizeAngle(
          Math.atan2(textPosition.y - defPoint1.y, textPosition.x - defPoint1.x)
        );
        const ccw12 = normalizeAngle(ang2 - ang1);
        const ccw21 = normalizeAngle(ang1 - ang2);
        if (ccw12 <= ANG_TOL || ccw21 <= ANG_TOL) {
          throw new Error('Hai tia đo góc DIMANGULAR trùng nhau hoặc góc bằng 0°.');
        }
        const tIn12 = normalizeAngle(angT - ang1) <= ccw12 + ANG_TOL;
        if (tIn12) {
          measurement = (ccw12 * 180) / Math.PI;
        } else {
          // Reorder defPoint2/defPoint3 so CCW sweep from defPoint2 -> defPoint3 contains textPosition.
          const tmp = defPoint2;
          defPoint2 = defPoint3;
          defPoint3 = tmp;
          measurement = (ccw21 * 180) / Math.PI;
        }
      }
      break;
    }

    case 'ordinate': {
      defPoint1 = assertPoint(params.defPoint1, 'Điểm đo tọa độ của DIMORDINATE');
      const datum = params.datumOrigin
        ? assertPoint(params.datumOrigin, 'Gốc tọa độ Datum của DIMORDINATE')
        : { x: 0, y: 0 };
      defPoint2 = datum;

      const dx = Math.abs(textPosition.x - defPoint1.x);
      const dy = Math.abs(textPosition.y - defPoint1.y);
      let axis: 'x' | 'y';
      if (params.ordinateAxis === 'x' || params.ordinateAxis === 'y') {
        axis = params.ordinateAxis;
      } else if (rotation !== undefined) {
        axis = Math.abs(Math.sin(rotation)) > Math.abs(Math.cos(rotation)) ? 'y' : 'x';
      } else {
        // Pulling leader vertically measures X-datum; pulling horizontally measures Y-datum.
        axis = dy >= dx ? 'x' : 'y';
      }
      rotation = axis === 'x' ? 0 : Math.PI / 2;
      measurement = cleanSignedZero(axis === 'x' ? defPoint1.x - datum.x : defPoint1.y - datum.y);
      break;
    }

    default:
      throw new Error(`Loại kích thước DIMENSION không hợp lệ: ${String(params.kind)}.`);
  }

  const entity: DimensionCadEntity = {
    id: makeId(params.id),
    type: 'DIMENSION',
    kind: params.kind,
    defPoint1,
    ...(defPoint2 !== undefined ? { defPoint2 } : {}),
    ...(defPoint3 !== undefined ? { defPoint3 } : {}),
    textPosition,
    ...(params.textOverride !== undefined && params.textOverride.trim().length > 0
      ? { textOverride: params.textOverride }
      : {}),
    measurement,
    ...(rotation !== undefined ? { rotation } : {}),
    style,
    layer,
    color: params.color ?? 'ByLayer',
    visible: params.visible ?? true,
    locked: params.locked ?? false,
    cncIntent: 'non-cut',
  };
  if (params.lineType !== undefined) entity.lineType = params.lineType;
  if (params.lineWeight !== undefined) entity.lineWeight = params.lineWeight;
  return entity;
}

/**
 * Computes vector geometry (extension lines, dimension lines, closed ISO-25 arrowheads,
 * formatted label text, anchor, rotation, and bounding box) for any `DimensionCadEntity`.
 * Suitable for both Konva `<Shape>` / `<Line>` rendering and `plotPdfComposer` vector PDF output.
 */
export function computeDimensionGeometry(
  dim: DimensionCadEntity,
  precision?: number
): DimensionGeometry {
  const linearPrec = clampPrecision(precision, 2);
  const angularPrec = clampPrecision(precision, 1);
  const textHeight = DEFAULT_ISO25_TEXT_HEIGHT;
  const arrowSize = DEFAULT_ISO25_ARROW_SIZE;
  const extOffset = DEFAULT_ISO25_EXT_OFFSET;
  const extExtend = DEFAULT_ISO25_EXT_EXTEND;
  const textGap = DEFAULT_ISO25_TEXT_GAP;

  const segments: Array<[Point2D, Point2D]> = [];
  const arrows: Array<[Point2D, Point2D, Point2D]> = [];
  let labelText = '';
  let labelPosition: Point2D = { x: dim.textPosition.x, y: dim.textPosition.y };
  let labelAngleRad = 0;
  let measurement = dim.measurement ?? 0;

  if (dim.kind === 'linear' || dim.kind === 'aligned') {
    const p1 = dim.defPoint1;
    const p2 = dim.defPoint2 ?? dim.defPoint1;
    const angle =
      dim.kind === 'aligned'
        ? Math.atan2(p2.y - p1.y, p2.x - p1.x)
        : dim.rotation !== undefined && Number.isFinite(dim.rotation)
          ? dim.rotation
          : inferLinearRotation(p1, p2, dim.textPosition);

    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const nx = -uy;
    const ny = ux;

    const lineN = dim.textPosition.x * nx + dim.textPosition.y * ny;
    const p1N = p1.x * nx + p1.y * ny;
    const p2N = p2.x * nx + p2.y * ny;

    const d1: Point2D = { x: p1.x + (lineN - p1N) * nx, y: p1.y + (lineN - p1N) * ny };
    const d2: Point2D = { x: p2.x + (lineN - p2N) * nx, y: p2.y + (lineN - p2N) * ny };

    const span = dist(d1, d2);
    measurement = span;

    // Extension lines from defPoints to dimension line with ISO-25 offset & overshoot.
    for (const [orig, target] of [
      [p1, d1],
      [p2, d2],
    ] as const) {
      const extLen = dist(orig, target);
      if (extLen > EPS) {
        const ex = (target.x - orig.x) / extLen;
        const ey = (target.y - orig.y) / extLen;
        const startOffset = extLen > extOffset * 1.2 ? extOffset : 0;
        segments.push([
          { x: orig.x + ex * startOffset, y: orig.y + ey * startOffset },
          { x: target.x + ex * extExtend, y: target.y + ey * extExtend },
        ]);
      }
    }

    // Dimension line and closed arrowheads.
    if (span > EPS) {
      segments.push([d1, d2]);
      const dx = (d2.x - d1.x) / span;
      const dy = (d2.y - d1.y) / span;
      const effectiveArrow = Math.min(arrowSize, span * 0.45);
      arrows.push(buildArrowTriangle(d1, { x: -dx, y: -dy }, effectiveArrow));
      arrows.push(buildArrowTriangle(d2, { x: dx, y: dy }, effectiveArrow));

      labelAngleRad = readableTextAngle(Math.atan2(dy, dx));
      const upX = -Math.sin(labelAngleRad);
      const upY = Math.cos(labelAngleRad);
      const mid: Point2D = { x: (d1.x + d2.x) / 2, y: (d1.y + d2.y) / 2 };
      labelPosition = {
        x: mid.x + upX * (textGap + textHeight * 0.5),
        y: mid.y + upY * (textGap + textHeight * 0.5),
      };
    }

    labelText = dim.textOverride ?? formatMetricNumber(measurement, linearPrec);
  } else if (dim.kind === 'radius') {
    const center = dim.defPoint1;
    const rim = dim.defPoint2 ?? dim.textPosition;
    const r = dist(center, rim);
    measurement = r;

    const ux = r > EPS ? (rim.x - center.x) / r : 1;
    const uy = r > EPS ? (rim.y - center.y) / r : 0;

    // Subtle center cross tick (ISO-25 center marker)
    const tick = Math.min(arrowSize * 0.5, Math.max(0.5, r * 0.15));
    segments.push([
      { x: center.x - tick, y: center.y },
      { x: center.x + tick, y: center.y },
    ]);
    segments.push([
      { x: center.x, y: center.y - tick },
      { x: center.x, y: center.y + tick },
    ]);

    const tDist = dist(center, dim.textPosition);
    const isOutside = tDist > r + EPS;
    const effectiveArrow = Math.min(arrowSize, Math.max(0.5, r * 0.6));

    if (isOutside) {
      segments.push([center, rim]);
      segments.push([rim, dim.textPosition]);
      arrows.push(buildArrowTriangle(rim, { x: -ux, y: -uy }, effectiveArrow));
      labelAngleRad = 0;
      const dirX = dim.textPosition.x >= center.x ? 1 : -1;
      const shelfEnd = { x: dim.textPosition.x + dirX * (textHeight * 1.2), y: dim.textPosition.y };
      segments.push([dim.textPosition, shelfEnd]);
      labelPosition = {
        x: shelfEnd.x + dirX * (textGap + textHeight * 0.5),
        y: shelfEnd.y + textGap * 0.5,
      };
    } else {
      segments.push([center, rim]);
      arrows.push(buildArrowTriangle(rim, { x: ux, y: uy }, effectiveArrow));
      labelAngleRad = readableTextAngle(Math.atan2(uy, ux));
      const upX = -Math.sin(labelAngleRad);
      const upY = Math.cos(labelAngleRad);
      labelPosition = {
        x: (center.x + rim.x) / 2 + upX * (textGap + textHeight * 0.5),
        y: (center.y + rim.y) / 2 + upY * (textGap + textHeight * 0.5),
      };
    }

    labelText = dim.textOverride ?? `R${formatMetricNumber(measurement, linearPrec)}`;
  } else if (dim.kind === 'diameter') {
    const p1 = dim.defPoint1;
    const p2 = dim.defPoint2 ?? dim.textPosition;
    const span = dist(p1, p2);
    // Support both canonical opposite-rim points (defPoint3 = center, measurement ≈ span)
    // and legacy center+rim representation if measurement ≈ 2 * span.
    const isCenterAndRim =
      dim.defPoint3 === undefined &&
      dim.measurement !== undefined &&
      Math.abs(dim.measurement - 2 * span) <= 1e-3 * Math.max(1, dim.measurement);

    const rimA: Point2D = isCenterAndRim
      ? { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y }
      : p1;
    const rimB: Point2D = p2;
    const dia = dist(rimA, rimB);
    const center: Point2D = { x: (rimA.x + rimB.x) / 2, y: (rimA.y + rimB.y) / 2 };
    measurement = dia;

    if (dia > EPS) {
      const ux = (rimB.x - rimA.x) / dia;
      const uy = (rimB.y - rimA.y) / dia;
      const effectiveArrow = Math.min(arrowSize, dia * 0.35);

      segments.push([rimA, rimB]);
      arrows.push(buildArrowTriangle(rimA, { x: -ux, y: -uy }, effectiveArrow));
      arrows.push(buildArrowTriangle(rimB, { x: ux, y: uy }, effectiveArrow));

      const tDistFromCenter = dist(center, dim.textPosition);
      if (tDistFromCenter > dia / 2 + EPS) {
        const nearRim =
          dist(dim.textPosition, rimB) <= dist(dim.textPosition, rimA) ? rimB : rimA;
        segments.push([nearRim, dim.textPosition]);
        const dirX = dim.textPosition.x >= center.x ? 1 : -1;
        const shelfEnd = { x: dim.textPosition.x + dirX * (textHeight * 1.2), y: dim.textPosition.y };
        segments.push([dim.textPosition, shelfEnd]);
        labelAngleRad = 0;
        labelPosition = {
          x: shelfEnd.x + dirX * (textGap + textHeight * 0.5),
          y: shelfEnd.y + textGap * 0.5,
        };
      } else {
        labelAngleRad = readableTextAngle(Math.atan2(uy, ux));
        const upX = -Math.sin(labelAngleRad);
        const upY = Math.cos(labelAngleRad);
        labelPosition = {
          x: center.x + upX * (textGap + textHeight * 0.5),
          y: center.y + upY * (textGap + textHeight * 0.5),
        };
      }
    }

    labelText = dim.textOverride ?? `Ø${formatMetricNumber(measurement, linearPrec)}`;
  } else if (dim.kind === 'angular') {
    const vertex = dim.defPoint1;
    const ray1Pt = dim.defPoint2 ?? { x: vertex.x + 10, y: vertex.y };
    const ray2Pt = dim.defPoint3 ?? { x: vertex.x, y: vertex.y + 10 };

    const ang1 = normalizeAngle(Math.atan2(ray1Pt.y - vertex.y, ray1Pt.x - vertex.x));
    const ang2 = normalizeAngle(Math.atan2(ray2Pt.y - vertex.y, ray2Pt.x - vertex.x));
    const ccw12 = normalizeAngle(ang2 - ang1);
    const ccw21 = normalizeAngle(ang1 - ang2);

    let startAng = ang1;
    let sweep = ccw12;

    if (dim.measurement !== undefined && Number.isFinite(dim.measurement) && dim.measurement > 0) {
      const targetRad = (dim.measurement * Math.PI) / 180;
      if (Math.abs(ccw21 - targetRad) < Math.abs(ccw12 - targetRad)) {
        startAng = ang2;
        sweep = ccw21;
      }
    } else {
      const angT = normalizeAngle(
        Math.atan2(dim.textPosition.y - vertex.y, dim.textPosition.x - vertex.x)
      );
      if (normalizeAngle(angT - ang1) > ccw12 + ANG_TOL) {
        startAng = ang2;
        sweep = ccw21;
      }
    }

    measurement = (sweep * 180) / Math.PI;
    const arcRadius = Math.max(textHeight * 2, dist(vertex, dim.textPosition));

    // Extension lines along both rays out to arcRadius + extExtend.
    for (const [rayPt, rayAng] of [
      [ray1Pt, startAng],
      [ray2Pt, normalizeAngle(startAng + sweep)],
    ] as const) {
      const ux = Math.cos(rayAng);
      const uy = Math.sin(rayAng);
      const ptDist = dist(vertex, rayPt);
      const extStart = ptDist < arcRadius ? Math.min(arcRadius, ptDist + extOffset) : Math.max(0, arcRadius - extExtend);
      const extEnd = Math.max(ptDist, arcRadius) + extExtend;
      if (extEnd - extStart > EPS) {
        segments.push([
          { x: vertex.x + ux * extStart, y: vertex.y + uy * extStart },
          { x: vertex.x + ux * extEnd, y: vertex.y + uy * extEnd },
        ]);
      }
    }

    // Dimension arc polyline segments.
    const steps = Math.max(8, Math.ceil(sweep / (Math.PI / 36)));
    let prevPt: Point2D = {
      x: vertex.x + arcRadius * Math.cos(startAng),
      y: vertex.y + arcRadius * Math.sin(startAng),
    };
    const arcStartPt = prevPt;
    for (let i = 1; i <= steps; i++) {
      const a = startAng + (sweep * i) / steps;
      const curPt: Point2D = {
        x: vertex.x + arcRadius * Math.cos(a),
        y: vertex.y + arcRadius * Math.sin(a),
      };
      segments.push([prevPt, curPt]);
      prevPt = curPt;
    }
    const arcEndPt = prevPt;

    // Tangential arrowheads at start and end of dimension arc.
    const effectiveArrow = Math.min(arrowSize, Math.max(0.5, arcRadius * sweep * 0.35));
    const endAng = startAng + sweep;
    // Start arrow points CW (reverse of CCW sweep): tangent (-sin, cos) negated => (sin, -cos)
    arrows.push(
      buildArrowTriangle(arcStartPt, { x: Math.sin(startAng), y: -Math.cos(startAng) }, effectiveArrow)
    );
    // End arrow points CCW: tangent (-sin, cos)
    arrows.push(
      buildArrowTriangle(arcEndPt, { x: -Math.sin(endAng), y: Math.cos(endAng) }, effectiveArrow)
    );

    const midAng = startAng + sweep / 2;
    labelPosition = {
      x: vertex.x + (arcRadius + textGap + textHeight * 0.6) * Math.cos(midAng),
      y: vertex.y + (arcRadius + textGap + textHeight * 0.6) * Math.sin(midAng),
    };
    labelAngleRad = 0;
    labelText = dim.textOverride ?? `${formatMetricNumber(measurement, angularPrec)}°`;
  } else if (dim.kind === 'ordinate') {
    const feat = dim.defPoint1;
    const datum = dim.defPoint2 ?? { x: 0, y: 0 };
    const isY =
      dim.rotation !== undefined && Number.isFinite(dim.rotation)
        ? Math.abs(Math.sin(dim.rotation)) > Math.abs(Math.cos(dim.rotation))
        : Math.abs(dim.textPosition.x - feat.x) > Math.abs(dim.textPosition.y - feat.y);

    const axis: 'x' | 'y' = isY ? 'y' : 'x';
    measurement = cleanSignedZero(axis === 'x' ? feat.x - datum.x : feat.y - datum.y);

    const tx = dim.textPosition.x;
    const ty = dim.textPosition.y;
    const dx = tx - feat.x;
    const dy = ty - feat.y;

    if (axis === 'x') {
      // Vertical datum leader with optional ISO jog if textPosition is offset laterally.
      const signY = dy >= 0 ? 1 : -1;
      const startY = Math.abs(dy) > extOffset * 2 ? feat.y + signY * extOffset : feat.y;
      const startPt: Point2D = { x: feat.x, y: startY };
      if (Math.abs(dx) <= EPS) {
        segments.push([startPt, { x: feat.x, y: ty }]);
      } else {
        const jogY1 = startY + (ty - startY) * 0.55;
        const jogY2 = startY + (ty - startY) * 0.8;
        const elbow1: Point2D = { x: feat.x, y: jogY1 };
        const elbow2: Point2D = { x: tx, y: jogY2 };
        segments.push([startPt, elbow1], [elbow1, elbow2], [elbow2, { x: tx, y: ty }]);
      }
      labelPosition = {
        x: tx,
        y: ty + signY * (textGap + textHeight * 0.5),
      };
      labelAngleRad = 0;
    } else {
      // Horizontal datum leader with optional ISO jog if textPosition is offset vertically.
      const signX = dx >= 0 ? 1 : -1;
      const startX = Math.abs(dx) > extOffset * 2 ? feat.x + signX * extOffset : feat.x;
      const startPt: Point2D = { x: startX, y: feat.y };
      if (Math.abs(dy) <= EPS) {
        segments.push([startPt, { x: tx, y: feat.y }]);
      } else {
        const jogX1 = startX + (tx - startX) * 0.55;
        const jogX2 = startX + (tx - startX) * 0.8;
        const elbow1: Point2D = { x: jogX1, y: feat.y };
        const elbow2: Point2D = { x: jogX2, y: ty };
        segments.push([startPt, elbow1], [elbow1, elbow2], [elbow2, { x: tx, y: ty }]);
      }
      labelPosition = {
        x: tx + signX * (textGap + textHeight * 0.5),
        y: ty,
      };
      labelAngleRad = 0;
    }

    labelText =
      dim.textOverride ??
      `${axis === 'x' ? 'X' : 'Y'}=${formatMetricNumber(measurement, linearPrec)}`;
  }

  // Compute tight overall bounds covering segments, arrows, and label text extents.
  const bounds = emptyBounds();
  for (const [a, b] of segments) {
    expandBoundsWithPoint(bounds, a);
    expandBoundsWithPoint(bounds, b);
  }
  for (const [a, b, c] of arrows) {
    expandBoundsWithPoint(bounds, a);
    expandBoundsWithPoint(bounds, b);
    expandBoundsWithPoint(bounds, c);
  }
  const labelW = Math.max(textHeight, Array.from(labelText).length * textHeight * CHAR_WIDTH_RATIO);
  const labelCorners = rotatedBoxCorners(
    labelPosition,
    labelAngleRad,
    -labelW / 2,
    labelW / 2,
    -textHeight / 2,
    textHeight / 2
  );
  for (const c of labelCorners) {
    expandBoundsWithPoint(bounds, c);
  }
  if (!Number.isFinite(bounds.minX)) {
    expandBoundsWithPoint(bounds, dim.defPoint1);
    expandBoundsWithPoint(bounds, dim.textPosition);
  }

  return {
    segments,
    arrows,
    labelText,
    labelPosition,
    labelAngleRad,
    textHeight,
    bounds,
    measurement,
  };
}

// ============================================================================
// #23 F-MLEADER-CALLOUT — Multi-Leader Fabrication Callouts
// ============================================================================

/**
 * Creates a validated `MLeaderCadEntity` (`MLEADER` / `MLD`) with arrowhead at `arrowTip` (`P1`),
 * diagonal leader to `landingPoint` (`P2`), horizontal landing shelf (`P2 -> P3`), and UTF-8 note.
 * Always tagged `cncIntent: 'non-cut'`.
 */
export function createMLeaderEntity(params: CreateMLeaderParams): MLeaderCadEntity {
  const arrowTip = assertPoint(params.arrowTip, 'Đầu mũi tên P1 của MLEADER');
  const landingPoint = assertPoint(params.landingPoint, 'Điểm bẻ ngang P2 của MLEADER');
  if (dist(arrowTip, landingPoint) <= EPS) {
    throw new Error(
      'Điểm bẻ ngang (P2) phải cách đầu mũi tên (P1) của MLEADER lớn hơn 1e-7 mm.'
    );
  }
  const text = assertValidTextContent(params.text, 'Nội dung ghi chú MLEADER');
  const height = assertValidTextHeight(params.height ?? DEFAULT_ISO25_TEXT_HEIGHT);
  const arrowSize = params.arrowSize ?? Math.max(DEFAULT_ISO25_ARROW_SIZE, height);
  if (!Number.isFinite(arrowSize) || arrowSize <= 0.05 || arrowSize > 1e4) {
    throw new Error('Kích thước mũi tên MLEADER (Arrow Size) phải nằm trong khoảng (0.05, 10.000] mm.');
  }

  const landingLength = params.landingLength ?? Math.max(height * 2.5, arrowSize * 2);
  if (!Number.isFinite(landingLength) || landingLength <= EPS || landingLength > COORD_LIMIT) {
    throw new Error('Chiều dài đoạn ngang (Landing) của MLEADER không hợp lệ.');
  }

  const direction: 1 | -1 = landingPoint.x >= arrowTip.x ? 1 : -1;
  const shelfEnd = assertPoint(
    { x: landingPoint.x + direction * landingLength, y: landingPoint.y },
    'Điểm cuối đoạn ngang P3 của MLEADER'
  );
  const textPosition = assertPoint(
    { x: shelfEnd.x + direction * (height * 0.4), y: shelfEnd.y },
    'Vị trí chữ MLEADER'
  );

  const layer = params.layer && params.layer.trim().length > 0 ? params.layer : 'DIM';
  const entity: MLeaderCadEntity = {
    id: makeId(params.id),
    type: 'MLEADER',
    vertices: [arrowTip, landingPoint, shelfEnd],
    text,
    textPosition,
    height,
    arrowSize,
    layer,
    color: params.color ?? 'ByLayer',
    visible: params.visible ?? true,
    locked: params.locked ?? false,
    cncIntent: 'non-cut',
  };
  if (params.lineType !== undefined) entity.lineType = params.lineType;
  if (params.lineWeight !== undefined) entity.lineWeight = params.lineWeight;
  return entity;
}

/**
 * Computes arrowhead triangle, leader & landing shelf segments, text anchor/alignment,
 * and bounding box for a `MLeaderCadEntity`.
 */
export function computeMLeaderGeometry(mleader: MLeaderCadEntity): MLeaderGeometry {
  const verts = mleader.vertices;
  const arrowTip: Point2D = verts[0] ? { x: verts[0].x, y: verts[0].y } : { x: 0, y: 0 };
  const landingPoint: Point2D = verts[1]
    ? { x: verts[1].x, y: verts[1].y }
    : { x: mleader.textPosition.x, y: mleader.textPosition.y };

  const height = Math.max(TEXT_MIN_HEIGHT, mleader.height || DEFAULT_ISO25_TEXT_HEIGHT);
  const arrowSize = mleader.arrowSize ?? Math.max(DEFAULT_ISO25_ARROW_SIZE, height);
  const direction: 1 | -1 = landingPoint.x >= arrowTip.x ? 1 : -1;

  const shelfEnd: Point2D =
    verts.length >= 3
      ? { x: verts[2].x, y: verts[2].y }
      : {
          x: landingPoint.x + direction * Math.max(height * 2.5, arrowSize * 2),
          y: landingPoint.y,
        };

  const leaderLen = dist(arrowTip, landingPoint);
  const effectiveArrow = Math.min(arrowSize, leaderLen > EPS ? leaderLen * 0.7 : arrowSize);
  const pointingDir: Point2D =
    leaderLen > EPS
      ? { x: (arrowTip.x - landingPoint.x) / leaderLen, y: (arrowTip.y - landingPoint.y) / leaderLen }
      : { x: -direction, y: 0 };

  const arrow = buildArrowTriangle(arrowTip, pointingDir, effectiveArrow);
  const segments: Array<[Point2D, Point2D]> = [
    [arrowTip, landingPoint],
    [landingPoint, shelfEnd],
  ];

  const textAnchor: Point2D = {
    x: shelfEnd.x + direction * (height * 0.4),
    y: shelfEnd.y,
  };
  const textAlign: 'left' | 'right' = direction === 1 ? 'left' : 'right';
  const lines = mleader.text.replace(/\r\n/g, '\n').split('\n');
  const maxChars = Math.max(1, ...lines.map((l) => Array.from(l).length));
  const textW = maxChars * height * CHAR_WIDTH_RATIO;
  const textH = height + Math.max(0, lines.length - 1) * height * DEFAULT_LINE_SPACING;

  const bounds = emptyBounds();
  for (const [a, b] of segments) {
    expandBoundsWithPoint(bounds, a);
    expandBoundsWithPoint(bounds, b);
  }
  for (const pt of arrow) {
    expandBoundsWithPoint(bounds, pt);
  }

  const textMinX = textAlign === 'left' ? textAnchor.x : textAnchor.x - textW;
  const textMaxX = textAlign === 'left' ? textAnchor.x + textW : textAnchor.x;
  expandBoundsWithPoint(bounds, { x: textMinX, y: textAnchor.y - textH / 2 });
  expandBoundsWithPoint(bounds, { x: textMaxX, y: textAnchor.y + textH / 2 });

  return {
    arrowTip,
    landingPoint,
    shelfEnd,
    direction,
    segments,
    arrow,
    textAnchor,
    textAlign,
    lines,
    textHeight: height,
    bounds,
  };
}

// ============================================================================
// Safe Canvas2D Text Drawing Helper for Konva `<Shape sceneFunc>`
// ============================================================================

/**
 * Safely renders single- or multi-line UTF-8 text inside a Konva `<Shape sceneFunc>`.
 * Guards every Canvas2D method (`ctx.fillText`, `ctx.save`, `ctx.translate`, etc.) so
 * minimal unit-test mocks that only stub `beginPath/moveTo/lineTo/arc/strokeShape` NEVER throw!
 *
 * Returns `true` when `ctx.fillText` was invoked, or `false` when gracefully skipped on a minimal mock.
 */
export function drawCadTextOnContext(
  ctx: Canvas2DTextLikeContext | null | undefined,
  options: DrawCadTextOptions
): boolean {
  if (!ctx || typeof ctx.fillText !== 'function') {
    return false;
  }
  if (
    typeof ctx.save !== 'function' ||
    typeof ctx.restore !== 'function' ||
    typeof ctx.translate !== 'function' ||
    typeof ctx.rotate !== 'function' ||
    typeof ctx.scale !== 'function'
  ) {
    return false;
  }

  const height = Math.max(TEXT_MIN_HEIGHT, options.height);
  const rotationRad = Number.isFinite(options.rotationRad) ? options.rotationRad! : 0;
  const lineSpacing = options.lineSpacing ?? DEFAULT_LINE_SPACING;
  const lines =
    options.maxWidth !== undefined && options.maxWidth > MTEXT_MIN_WIDTH
      ? wrapMTextLines(options.text, options.maxWidth, height)
      : options.text.replace(/\r\n/g, '\n').split('\n');
  const linePitch = height * lineSpacing;

  ctx.save();
  ctx.translate(options.position.x, options.position.y);
  if (Math.abs(rotationRad) > ANG_TOL) {
    ctx.rotate(rotationRad);
  }
  // MiniCAD's Konva <Stage> uses scaleY = -zoom (Y-up world coordinates), so flip Y locally
  // to draw upright text in Canvas2D.
  if (options.flipY !== false) {
    ctx.scale(1, -1);
  }

  ctx.font = `${height}px ${options.fontFamily ?? 'system-ui, -apple-system, "Segoe UI", sans-serif'}`;
  if (options.color) {
    ctx.fillStyle = options.color;
  }
  ctx.textAlign = options.align ?? 'left';
  ctx.textBaseline = options.baseline ?? 'alphabetic';

  let startY = 0;
  if (options.baseline === 'middle' && lines.length > 1) {
    startY = -((lines.length - 1) * linePitch) / 2;
  } else if (options.baseline === 'bottom' && lines.length > 1) {
    startY = -(lines.length - 1) * linePitch;
  }

  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], 0, startY + i * linePitch);
  }

  ctx.restore();
  return true;
}

/**
 * Convenience helper to render a `TextCadEntity` or `MTextCadEntity` inside a Konva `<Shape sceneFunc>`.
 * Safe against minimal mock contexts (never throws if `ctx.fillText` is absent).
 */
export function renderTextEntityOnContext(
  ctx: Canvas2DTextLikeContext | null | undefined,
  entity: TextCadEntity | MTextCadEntity,
  color: string
): boolean {
  if (entity.type === 'TEXT') {
    const baseline =
      entity.vAlign === 'top'
        ? 'top'
        : entity.vAlign === 'middle'
          ? 'middle'
          : entity.vAlign === 'bottom'
            ? 'bottom'
            : 'alphabetic';
    return drawCadTextOnContext(ctx, {
      text: entity.text,
      position: entity.position,
      height: entity.height,
      rotationRad: entity.rotation,
      color,
      align: entity.hAlign ?? 'left',
      baseline,
      flipY: true,
    });
  }

  const att = entity.attachment ?? 1;
  const col = (att - 1) % 3;
  const row = Math.floor((att - 1) / 3);
  const align: 'left' | 'center' | 'right' = col === 0 ? 'left' : col === 1 ? 'center' : 'right';
  const baseline: 'top' | 'middle' | 'bottom' = row === 0 ? 'top' : row === 1 ? 'middle' : 'bottom';

  return drawCadTextOnContext(ctx, {
    text: entity.text,
    position: entity.position,
    height: entity.height,
    rotationRad: entity.rotation,
    color,
    align,
    baseline,
    lineSpacing: entity.lineSpacing ?? DEFAULT_LINE_SPACING,
    maxWidth: entity.width,
    flipY: true,
  });
}
