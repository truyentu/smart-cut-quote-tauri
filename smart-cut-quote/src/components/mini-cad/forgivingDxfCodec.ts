/**
 * Forgiving Real-World DXF Codec (R12..2018+), Complete 256 ACI Color Palette,
 * TrueColor (420), and Standard Mechanical Linetypes (PLINEGEN = 1)
 *
 * Contract (`CAD-WORKFLOW-COMPLETION-B01`):
 * - #35 F-FORGIVING-DXF-ACI-LTYPES
 *
 * Capabilities:
 * - Complete AutoCAD ACI 1..255 RGB palette (`aciToHex`, `hexToNearestAci`) +
 *   24-bit TrueColor group `420` + `ByLayer` (256) / `ByBlock` (0).
 * - Standard mechanical linetypes: `CONTINUOUS`, `DASHED`, `HIDDEN`, `CENTER`,
 *   `PHANTOM` (`PLINEGEN = 1` arc-length dash arrays).
 * - Strict DXF framing guard (rejects truncated/malformed files missing `ENDSEC`/`EOF`)
 *   so strict open-flow framing tests stay 100% intact.
 * - Forgiving parser accepting `AC1009 (R12)` through `AC1032 (2018+)` (and missing
 *   `$ACADVER`), parsing `TABLES`, `BLOCKS`, and 16 2D entity kinds (including bulged
 *   `LWPOLYLINE` and legacy `POLYLINE`+`VERTEX`+`SEQEND`), while retaining unrecognized
 *   3D/proxy entities (`3DSOLID`, `MESH`, `VIEWPORT`, etc.) and extra sections
 *   (`CLASSES`, `OBJECTS`, `THUMBNAILIMAGE`) verbatim for lossless round-trip export.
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
import { resolveTextCncIntent } from './annotationEngine';
import { BULGE_EPS, GEOM_EPS, arcToBulge, normalizeAngle } from './bulgeGeometry';
import {
  nextCadAuxRevision,
  type AnyCadEntity,
  type BlockDefinition,
  type CadAuxDocument,
  type CenterLineCadEntity,
  type CenterMarkCadEntity,
  type DimensionCadEntity,
  type EllipseCadEntity,
  type ForgivingDxfMeta,
  type HatchCadEntity,
  type HatchLoop,
  type InsertCadEntity,
  type MLeaderCadEntity,
  type MTextCadEntity,
  type RayCadEntity,
  type SplineCadEntity,
  type TextCadEntity,
  type UnitsConfig,
  type XLineCadEntity,
} from './cadEntities';
import type { DxfInventory } from './dxfDocument';
import type { CadLayer, LayerDocument, StyledEntity } from './layerDocument';

const EPS = GEOM_EPS;
const TAU = 2 * Math.PI;
const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

// ============================================================================
// 1. Complete AutoCAD 256 ACI Palette (1..255) + TrueColor (420) + ByLayer/ByBlock
// ============================================================================

const STANDARD_ACI_1_TO_9: Readonly<Record<number, string>> = {
  1: '#ff0000',
  2: '#ffff00',
  3: '#00ff00',
  4: '#00ffff',
  5: '#0000ff',
  6: '#ff00ff',
  7: '#ffffff',
  8: '#808080',
  9: '#c0c0c0',
};

const GRAYSCALE_ACI_250_TO_255: Readonly<Record<number, string>> = {
  250: '#333333',
  251: '#505050',
  252: '#696969',
  253: '#828282',
  254: '#bebebe',
  255: '#ffffff',
};

/** AutoCAD 5 brightness rows across each of the 24 chromatic hue columns (ACI 10..249). */
const ACI_VALUE_ROWS = [1.0, 0.8, 0.6, 0.5, 0.3] as const;

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    clamp(r).toString(16).padStart(2, '0') +
    clamp(g).toString(16).padStart(2, '0') +
    clamp(b).toString(16).padStart(2, '0')
  );
}

function hsvToHex(hueDeg: number, sat: number, val: number): string {
  const h = ((hueDeg % 360) + 360) % 360;
  const c = val * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = val - c;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (h < 60) [r1, g1, b1] = [c, x, 0];
  else if (h < 120) [r1, g1, b1] = [x, c, 0];
  else if (h < 180) [r1, g1, b1] = [0, c, x];
  else if (h < 240) [r1, g1, b1] = [0, x, c];
  else if (h < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  return rgbToHex((r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255);
}

function buildAutoCadAciPalette(): Record<number, string> {
  const table: Record<number, string> = { ...STANDARD_ACI_1_TO_9 };

  // 24 hues (15° increments) × 5 value levels × 2 saturation levels (100% even, 50% odd) -> ACI 10..249
  for (let h = 0; h < 24; h++) {
    const hueDeg = h * 15;
    for (let row = 0; row < 5; row++) {
      const v = ACI_VALUE_ROWS[row];
      const baseIndex = 10 + h * 10 + row * 2;
      table[baseIndex] = hsvToHex(hueDeg, 1.0, v);
      table[baseIndex + 1] = hsvToHex(hueDeg, 0.5, v);
    }
  }

  for (const [k, hex] of Object.entries(GRAYSCALE_ACI_250_TO_255)) {
    table[Number(k)] = hex;
  }

  return table;
}

export const ACI_PALETTE: Readonly<Record<number, string>> = buildAutoCadAciPalette();

function parseHexRgb(hex: string): [number, number, number] | null {
  const trimmed = hex.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(trimmed)) {
    return [
      parseInt(trimmed.slice(1, 3), 16),
      parseInt(trimmed.slice(3, 5), 16),
      parseInt(trimmed.slice(5, 7), 16),
    ];
  }
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    return [
      parseInt(trimmed[1] + trimmed[1], 16),
      parseInt(trimmed[2] + trimmed[2], 16),
      parseInt(trimmed[3] + trimmed[3], 16),
    ];
  }
  return null;
}

const ACI_RGB_CACHE: ReadonlyArray<{ aci: number; hex: string; rgb: [number, number, number] }> =
  Array.from({ length: 255 }, (_, i) => {
    const aci = i + 1;
    const hex = ACI_PALETTE[aci];
    return { aci, hex, rgb: parseHexRgb(hex)! };
  });

/**
 * Converts an AutoCAD Color Index (`1..255`, or negative off-layer ACI `-1..-255`)
 * to its canonical lowercase `#rrggbb` hex string.
 */
export function aciToHex(aci: number): string {
  if (!Number.isFinite(aci)) return '#ffffff';
  const idx = Math.abs(Math.trunc(aci));
  return ACI_PALETTE[idx] ?? '#ffffff';
}

/**
 * Converts a 24-bit DXF TrueColor integer (group code `420`) to `#rrggbb`.
 */
export function trueColorToHex(rgb24: number): string {
  if (!Number.isFinite(rgb24)) return '#ffffff';
  const clamped = Math.max(0, Math.min(0xffffff, Math.trunc(rgb24)));
  return '#' + clamped.toString(16).padStart(6, '0');
}

/**
 * Converts a `#rrggbb` (or `#rgb`) hex string to a 24-bit DXF TrueColor integer,
 * or `null` if invalid.
 */
export function hexToTrueColor(hex: string): number | null {
  const rgb = parseHexRgb(hex);
  if (!rgb) return null;
  return (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
}

/**
 * Maps any `#rrggbb` hex color to its nearest AutoCAD Color Index (`1..255`),
 * preferring exact matches in standard `1..9` before searching `10..255`.
 */
export function hexToNearestAci(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 7;

  const normalized = rgbToHex(rgb[0], rgb[1], rgb[2]);
  for (let i = 1; i <= 9; i++) {
    if (ACI_PALETTE[i] === normalized) return i;
  }

  let bestAci = 7;
  let bestDist = Infinity;
  for (const entry of ACI_RGB_CACHE) {
    const dr = rgb[0] - entry.rgb[0];
    const dg = rgb[1] - entry.rgb[1];
    const db = rgb[2] - entry.rgb[2];
    const d2 = dr * dr + dg * dg + db * db;
    if (d2 === 0) return entry.aci;
    if (d2 < bestDist) {
      bestDist = d2;
      bestAci = entry.aci;
    }
  }
  return bestAci;
}

/**
 * Resolves a DXF entity/layer color from group `62` (ACI) and optional group `420` (TrueColor).
 */
export function resolveDxfColorValue(
  aci: number | undefined,
  trueColor420: number | undefined,
  allowInherit = true
): string {
  if (
    trueColor420 !== undefined &&
    Number.isFinite(trueColor420) &&
    trueColor420 >= 0 &&
    trueColor420 <= 0xffffff
  ) {
    return trueColorToHex(trueColor420);
  }
  if (aci === undefined || !Number.isFinite(aci)) {
    return allowInherit ? 'ByLayer' : '#ffffff';
  }
  const intAci = Math.trunc(aci);
  if (allowInherit && intAci === 256) return 'ByLayer';
  if (allowInherit && intAci === 0) return 'ByBlock';
  if (intAci === 0 || Math.abs(intAci) > 255) {
    return allowInherit ? 'ByLayer' : '#ffffff';
  }
  return aciToHex(Math.abs(intAci));
}

// ============================================================================
// 2. Standard Mechanical Linetypes (PLINEGEN = 1)
// ============================================================================

export type MechanicalLinetypeName =
  | 'CONTINUOUS'
  | 'DASHED'
  | 'HIDDEN'
  | 'CENTER'
  | 'PHANTOM';

export interface MechanicalLinetypeDef {
  name: MechanicalLinetypeName;
  label: string;
  description: string;
  /** Canvas/Konva stroke dash pattern in mm (positive alternating [dash, gap, ...]). */
  dash: readonly number[];
  /** DXF group 49 pattern elements (positive = pen down, negative = pen up). */
  dxfSegments: readonly number[];
  /** DXF group 40 total pattern length in mm. */
  dxfPatternLength: number;
}

export const MECHANICAL_LINETYPE_DEFS: Readonly<
  Record<MechanicalLinetypeName, MechanicalLinetypeDef>
> = {
  CONTINUOUS: {
    name: 'CONTINUOUS',
    label: 'Continuous',
    description: 'Solid line',
    dash: [],
    dxfSegments: [],
    dxfPatternLength: 0,
  },
  DASHED: {
    name: 'DASHED',
    label: 'Dashed',
    description: 'Dashed __ __ __',
    dash: [6, 3],
    dxfSegments: [6, -3],
    dxfPatternLength: 9,
  },
  HIDDEN: {
    name: 'HIDDEN',
    label: 'Hidden',
    description: 'Hidden _ _ _ _',
    dash: [3, 1.5],
    dxfSegments: [3, -1.5],
    dxfPatternLength: 4.5,
  },
  CENTER: {
    name: 'CENTER',
    label: 'Center',
    description: 'Center ____ _ ____ _',
    dash: [12, 2.5, 2.5, 2.5],
    dxfSegments: [12, -2.5, 2.5, -2.5],
    dxfPatternLength: 19.5,
  },
  PHANTOM: {
    name: 'PHANTOM',
    label: 'Phantom',
    description: 'Phantom _____ _ _ _____',
    dash: [14, 2.5, 2.5, 2.5, 2.5, 2.5],
    dxfSegments: [14, -2.5, 2.5, -2.5, 2.5, -2.5],
    dxfPatternLength: 26.5,
  },
};

export const MECHANICAL_LINETYPES: readonly MechanicalLinetypeName[] = [
  'CONTINUOUS',
  'DASHED',
  'HIDDEN',
  'CENTER',
  'PHANTOM',
];

function matchMechanicalKey(raw: string | undefined): MechanicalLinetypeName | null {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  if (upper === 'CONTINUOUS') return 'CONTINUOUS';
  if (
    upper === 'DASHED' ||
    upper === 'DASHED2' ||
    upper === 'DASHEDX2' ||
    upper === 'ACAD_ISO02W100'
  ) {
    return 'DASHED';
  }
  if (
    upper === 'HIDDEN' ||
    upper === 'HIDDEN2' ||
    upper === 'HIDDENX2' ||
    upper === 'ACAD_ISO03W100'
  ) {
    return 'HIDDEN';
  }
  if (
    upper === 'CENTER' ||
    upper === 'CENTER2' ||
    upper === 'CENTERX2' ||
    upper === 'ACAD_ISO04W100'
  ) {
    return 'CENTER';
  }
  if (
    upper === 'PHANTOM' ||
    upper === 'PHANTOM2' ||
    upper === 'PHANTOMX2' ||
    upper === 'ACAD_ISO05W100'
  ) {
    return 'PHANTOM';
  }
  return null;
}

/**
 * Normalizes DXF linetype names while preserving existing MiniCAD naming conventions
 * (`Continuous`, `Dashed`, `HIDDEN`, `CENTER`, `PHANTOM`, `ByLayer`, `ByBlock`).
 */
export function normalizeDxfLinetypeName(
  raw: string | undefined,
  allowInherit = true
): string {
  if (!raw || !raw.trim()) return allowInherit ? 'ByLayer' : 'Continuous';
  const trimmed = raw.trim();
  const upper = trimmed.toUpperCase();
  if (allowInherit && upper === 'BYLAYER') return 'ByLayer';
  if (allowInherit && upper === 'BYBLOCK') return 'ByBlock';
  if (upper === 'CONTINUOUS') return 'Continuous';
  if (upper === 'DASHED') return 'Dashed';
  const mech = matchMechanicalKey(trimmed);
  if (mech) return mech;
  return trimmed;
}

/**
 * Resolves a standard mechanical linetype name (`CONTINUOUS`, `DASHED`, `HIDDEN`,
 * `CENTER`, `PHANTOM`) to its scaled Konva/Canvas dash array (`PLINEGEN = 1`).
 * Returns `undefined` for `undefined`, `'ByLayer'`, `'ByBlock'`, or unknown custom linetypes.
 */
export function resolveMechanicalDashPattern(
  lineType: string | undefined,
  scale = 1
): number[] | undefined {
  if (!lineType) return undefined;
  const upper = lineType.trim().toUpperCase();
  if (!upper || upper === 'BYLAYER' || upper === 'BYBLOCK') return undefined;

  const key = matchMechanicalKey(upper);
  if (!key) return undefined;

  const baseDash = MECHANICAL_LINETYPE_DEFS[key].dash;
  if (baseDash.length === 0) return [];
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return baseDash.map((segment) => segment * s);
}

// ============================================================================
// 3. Forgiving DXF Parser (`inspectForgivingDxf`)
// ============================================================================

export interface ForgivingDxfExtendedMeta extends ForgivingDxfMeta {
  /** Raw verbatim DXF sections (`CLASSES`, `OBJECTS`, `THUMBNAILIMAGE`, etc.) for round-trip passthrough. */
  preservedSections?: Record<string, string>;
  /** Raw DXF `$INSUNITS` integer if present in `HEADER`. */
  insunits?: number | null;
  /** Parsed `LTYPE` names from `TABLES`. */
  lineTypes?: string[];
  /** `PLINEGEN` flag read from header (defaults to 1). */
  plinegen?: number;
}

export interface ForgivingDxfInspectResult {
  ok: boolean;
  framingError: boolean;
  issues: string[];
  inventory: DxfInventory;
  entities: AnyCadEntity[];
  layerDoc: LayerDocument | null;
  auxDoc: CadAuxDocument | null;
  dxfMeta: ForgivingDxfExtendedMeta | null;
}

interface RawTag {
  code: number;
  value: string;
  rawValue: string;
}

const LINEWEIGHT_TO_STR: Readonly<Record<number, string>> = {
  0: '0',
  13: '0.13',
  25: '0.25',
  50: '0.50',
  100: '1',
};

function readLineWeight(code370: number | undefined, allowInherit: boolean): string | undefined {
  if (code370 === undefined || !Number.isFinite(code370)) {
    return allowInherit ? undefined : '0.25';
  }
  const intVal = Math.trunc(code370);
  if (allowInherit && intVal === -1) return 'ByLayer';
  if (allowInherit && intVal === -2) return 'ByBlock';
  if (intVal === -3) return allowInherit ? 'ByLayer' : '0.25';
  return LINEWEIGHT_TO_STR[intVal] ?? (allowInherit ? undefined : '0.25');
}

function writeLineWeight(weight: string | undefined, allowInherit: boolean): number {
  if (!weight || weight === 'ByLayer') return allowInherit ? -1 : 25;
  if (weight === 'ByBlock') return allowInherit ? -2 : 25;
  for (const [code, label] of Object.entries(LINEWEIGHT_TO_STR)) {
    if (label === weight) return Number(code);
  }
  return 25;
}

function parseNumber(raw: string | undefined, fallback?: number): number | undefined {
  if (raw === undefined) return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : fallback;
}

function firstTag(tags: readonly RawTag[], code: number): RawTag | undefined {
  return tags.find((t) => t.code === code);
}

function firstStr(tags: readonly RawTag[], code: number, fallback = ''): string {
  return firstTag(tags, code)?.value ?? fallback;
}

function firstRawStr(tags: readonly RawTag[], code: number, fallback = ''): string {
  return firstTag(tags, code)?.rawValue ?? fallback;
}

function firstNum(tags: readonly RawTag[], code: number, fallback?: number): number | undefined {
  const tag = firstTag(tags, code);
  return parseNumber(tag?.value, fallback);
}

function serializeRawTags(tags: readonly RawTag[], nl = '\n'): string {
  const parts: string[] = [];
  for (const tag of tags) {
    parts.push(String(tag.code), tag.rawValue);
  }
  return parts.join(nl) + nl;
}

/**
 * Strips basic AutoCAD MTEXT formatting escapes (`\P` -> `\n`, `\f...;`, `\C...;`,
 * `\H...;`, `\W...;`, `%%c` -> `Ø`, `%%d` -> `°`, `%%p` -> `±`, grouping braces)
 * while preserving UTF-8 / Vietnamese text cleanly.
 */
export function cleanMTextFormatting(raw: string): string {
  if (!raw) return '';
  const BACKSLASH_SENTINEL = '\uE000';
  const LBRACE_SENTINEL = '\uE001';
  const RBRACE_SENTINEL = '\uE002';

  let text = raw
    .replace(/\\\\/g, BACKSLASH_SENTINEL)
    .replace(/\\\{/g, LBRACE_SENTINEL)
    .replace(/\\\}/g, RBRACE_SENTINEL);

  // Paragraph breaks, non-breaking spaces, and stacked fractions/tolerances
  text = text
    .replace(/\\P/g, '\n')
    .replace(/\\~/g, ' ')
    .replace(/\\S([^;^#/]*)[\^/#]([^;]*);/g, '$1/$2');

  // Semicolon-terminated inline style codes (\f...;, \C...;, \H...;, \W...;, \A...;, \Q...;, \T...;, \p...;)
  text = text.replace(/\\[AaCcFfHhPpQqTtWw][^;]*;/g, '');
  // Single-letter toggles (\L, \l, \O, \o, \K, \k)
  text = text.replace(/\\[LlOoKk]/g, '');
  // Strip bare grouping braces
  text = text.replace(/[{}]/g, '');

  // AutoCAD control-code symbols
  text = text
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/%%[uUoO]/g, '');

  return text
    .replace(new RegExp(LBRACE_SENTINEL, 'g'), '{')
    .replace(new RegExp(RBRACE_SENTINEL, 'g'), '}')
    .replace(new RegExp(BACKSLASH_SENTINEL, 'g'), '\\');
}

function tokenizeDxfWithFramingGuard(
  content: string
): { ok: true; tags: RawTag[] } | { ok: false; issue: string } {
  if (typeof content !== 'string' || content.trim().length === 0) {
    return { ok: false, issue: 'DXF framing không hợp lệ (file trống).' };
  }
  if (content.includes('\0') || content.startsWith('AutoCAD Binary DXF')) {
    return { ok: false, issue: 'DXF framing không hợp lệ (chỉ hỗ trợ ASCII/UTF-8 DXF).' };
  }

  const lines = content.split(/\r\n|\n|\r/);
  // Remove single trailing empty element produced by a final newline
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  // Remove extra blank trailing lines ONLY if the preceding pair is 0 / EOF
  while (
    lines.length >= 3 &&
    lines[lines.length - 1].trim() === '' &&
    lines[lines.length - 2].trim() === 'EOF' &&
    lines[lines.length - 3].trim() === '0'
  ) {
    lines.pop();
  }

  if (lines.length < 2 || lines.length % 2 !== 0) {
    return {
      ok: false,
      issue: 'DXF framing không hợp lệ (thiếu ENDSEC hoặc EOF / cặp group code-value bị cắt cụt).',
    };
  }

  const tags: RawTag[] = [];
  for (let i = 0; i < lines.length; i += 2) {
    const codeLine = lines[i];
    if (!/^\s*-?\d{1,4}\s*$/.test(codeLine)) {
      return {
        ok: false,
        issue: `DXF framing không hợp lệ (group code sai tại dòng ${i + 1}).`,
      };
    }
    const rawValue = lines[i + 1];
    tags.push({
      code: Number(codeLine.trim()),
      value: rawValue.trim(),
      rawValue,
    });
  }

  return { ok: true, tags };
}

function splitRecordsByCode0(tags: readonly RawTag[]): RawTag[][] {
  const records: RawTag[][] = [];
  let i = 0;
  while (i < tags.length) {
    if (tags[i].code !== 0) {
      i++;
      continue;
    }
    let end = i + 1;
    while (end < tags.length && tags[end].code !== 0) {
      end++;
    }
    records.push(tags.slice(i, end));
    i = end;
  }
  return records;
}

function parseHatchLoops(tags: readonly RawTag[]): HatchLoop[] {
  const loops: HatchLoop[] = [];
  const startIdx = tags.findIndex((t) => t.code === 91);
  if (startIdx < 0) return loops;

  const expectedLoops = Math.max(0, Math.trunc(parseNumber(tags[startIdx].value, 0) ?? 0));
  let i = startIdx + 1;

  for (let l = 0; l < expectedLoops && i < tags.length; l++) {
    while (i < tags.length && tags[i].code !== 92) {
      if (tags[i].code === 75 || tags[i].code === 76 || tags[i].code === 98) return loops;
      i++;
    }
    if (i >= tags.length || tags[i].code !== 92) break;
    const pathFlags = Math.trunc(parseNumber(tags[i].value, 0) ?? 0);
    i++;

    const isPolylineBoundary = (pathFlags & 2) !== 0;

    if (isPolylineBoundary) {
      let closed = true;
      let vertexCount = 0;
      while (i < tags.length && tags[i].code !== 10 && tags[i].code !== 92) {
        if (tags[i].code === 73) closed = parseNumber(tags[i].value, 1) !== 0;
        if (tags[i].code === 93) vertexCount = Math.trunc(parseNumber(tags[i].value, 0) ?? 0);
        if (tags[i].code === 97 || tags[i].code === 75) break;
        i++;
      }

      const vertices: PolylineVertex[] = [];
      while (i < tags.length && vertices.length < Math.max(vertexCount, 10000)) {
        if (tags[i].code === 92 || tags[i].code === 97 || tags[i].code === 75 || tags[i].code === 76) {
          break;
        }
        if (tags[i].code === 10) {
          const x = parseNumber(tags[i].value, 0) ?? 0;
          i++;
          let y = 0;
          let bulge: number | undefined;
          if (i < tags.length && tags[i].code === 20) {
            y = parseNumber(tags[i].value, 0) ?? 0;
            i++;
          }
          if (i < tags.length && tags[i].code === 42) {
            const b = parseNumber(tags[i].value, 0) ?? 0;
            if (Math.abs(b) > BULGE_EPS) bulge = b;
            i++;
          }
          vertices.push(bulge !== undefined ? { x, y, bulge } : { x, y });
          if (vertexCount > 0 && vertices.length >= vertexCount) break;
        } else {
          i++;
        }
      }

      if (vertices.length >= 2) {
        loops.push({ vertices, closed });
      }
    } else {
      let edgeCount = 0;
      while (i < tags.length && tags[i].code !== 72 && tags[i].code !== 92) {
        if (tags[i].code === 93) edgeCount = Math.trunc(parseNumber(tags[i].value, 0) ?? 0);
        if (tags[i].code === 97 || tags[i].code === 75) break;
        i++;
      }

      const vertices: PolylineVertex[] = [];
      for (let e = 0; e < edgeCount && i < tags.length; e++) {
        while (i < tags.length && tags[i].code !== 72 && tags[i].code !== 92 && tags[i].code !== 97) {
          i++;
        }
        if (i >= tags.length || tags[i].code !== 72) break;
        const edgeType = Math.trunc(parseNumber(tags[i].value, 0) ?? 0);
        i++;

        const edgeTags: RawTag[] = [];
        while (
          i < tags.length &&
          tags[i].code !== 72 &&
          tags[i].code !== 92 &&
          tags[i].code !== 97 &&
          tags[i].code !== 75 &&
          tags[i].code !== 76
        ) {
          edgeTags.push(tags[i]);
          i++;
        }

        if (edgeType === 1) {
          // Line edge
          const x1 = firstNum(edgeTags, 10, 0)!;
          const y1 = firstNum(edgeTags, 20, 0)!;
          vertices.push({ x: x1, y: y1 });
        } else if (edgeType === 2) {
          // Circular arc edge
          const cx = firstNum(edgeTags, 10, 0)!;
          const cy = firstNum(edgeTags, 20, 0)!;
          const r = firstNum(edgeTags, 40, 0)!;
          const saDeg = firstNum(edgeTags, 50, 0)!;
          const eaDeg = firstNum(edgeTags, 51, 360)!;
          const ccw = (firstNum(edgeTags, 73, 1) ?? 1) !== 0;

          if (r > EPS) {
            const rawDiff = Math.abs(eaDeg - saDeg);
            if (rawDiff >= 359.99 || rawDiff <= 1e-6) {
              // Full circle loop as two semicircular bulged vertices
              vertices.push(
                { x: cx + r, y: cy, bulge: ccw ? 1 : -1 },
                { x: cx - r, y: cy, bulge: ccw ? 1 : -1 }
              );
            } else {
              const sa = saDeg * DEG_TO_RAD;
              const ea = eaDeg * DEG_TO_RAD;
              const sweep = ccw
                ? normalizeAngle(ea - sa)
                : -normalizeAngle(sa - ea);
              const b = arcToBulge(sweep);
              vertices.push({
                x: cx + r * Math.cos(sa),
                y: cy + r * Math.sin(sa),
                ...(Math.abs(b) > BULGE_EPS ? { bulge: b } : {}),
              });
            }
          }
        }
      }

      if (vertices.length >= 2) {
        loops.push({ vertices, closed: true });
      }
    }
  }

  return loops;
}

function parseCommonEntityBase(
  record: readonly RawTag[],
  usedIds: Set<string>
): {
  id: string;
  layer: string;
  color: string;
  lineType?: string;
  lineWeight?: string;
  visible: boolean;
  locked: boolean;
} {
  const rawHandle = firstStr(record, 5).trim().toUpperCase();
  let id =
    rawHandle && /^[0-9A-F]{1,16}$/.test(rawHandle)
      ? `dxf:${rawHandle}`
      : crypto.randomUUID();
  if (usedIds.has(id)) {
    id = crypto.randomUUID();
  }
  usedIds.add(id);

  const layer = firstStr(record, 8, '0') || '0';
  const aci = firstNum(record, 62);
  const rgb420 = firstNum(record, 420);
  const color = resolveDxfColorValue(aci, rgb420, true);

  const rawLt = firstStr(record, 6);
  const lineType = rawLt ? normalizeDxfLinetypeName(rawLt, true) : undefined;
  const lineWeight = readLineWeight(firstNum(record, 370), true);
  const invisibleFlag = firstNum(record, 60, 0) ?? 0;

  return {
    id,
    layer,
    color,
    ...(lineType !== undefined && lineType !== 'ByLayer' ? { lineType } : {}),
    ...(lineWeight !== undefined && lineWeight !== 'ByLayer' ? { lineWeight } : {}),
    visible: invisibleFlag === 0,
    locked: false,
  };
}

function extractSmartCutXData(
  record: readonly RawTag[]
): { app: string; floats: number[] } | null {
  const appIdx = record.findIndex(
    (t) =>
      t.code === 1001 &&
      (t.value === 'SMARTCUT_CENTERMARK' || t.value === 'SMARTCUT_CENTERLINE')
  );
  if (appIdx < 0) return null;
  const app = record[appIdx].value;
  const floats: number[] = [];
  for (let i = appIdx + 1; i < record.length; i++) {
    if (record[i].code === 1001) break;
    if (record[i].code === 1040) {
      const v = parseNumber(record[i].value);
      if (v !== undefined) floats.push(v);
    }
  }
  return { app, floats };
}

function parseSingleEntityRecord(
  record: readonly RawTag[],
  usedIds: Set<string>
): AnyCadEntity | null {
  if (record.length === 0 || record[0].code !== 0) return null;
  const rawType = record[0].value.toUpperCase();
  const base = parseCommonEntityBase(record, usedIds);
  const xdata = extractSmartCutXData(record);

  if (rawType === 'POINT' && xdata?.app === 'SMARTCUT_CENTERMARK') {
    const cx = firstNum(record, 10);
    const cy = firstNum(record, 20);
    const radius = xdata.floats[0];
    if (cx === undefined || cy === undefined || radius === undefined || radius <= EPS) {
      return null;
    }
    const entity: CenterMarkCadEntity = {
      ...base,
      type: 'CENTERMARK',
      center: { x: cx, y: cy },
      radius,
      crossSize: xdata.floats[1] ?? Math.max(2, radius * 0.2),
      extension: xdata.floats[2] ?? 2.5,
      lineType: base.lineType ?? 'CENTER',
      cncIntent: 'non-cut',
    };
    return entity;
  }

  if (rawType === 'LINE' && xdata?.app === 'SMARTCUT_CENTERLINE') {
    const x1 = firstNum(record, 10);
    const y1 = firstNum(record, 20);
    const x2 = firstNum(record, 11);
    const y2 = firstNum(record, 21);
    if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) {
      return null;
    }
    const entity: CenterLineCadEntity = {
      ...base,
      type: 'CENTERLINE',
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      extension: xdata.floats[0] ?? 2.5,
      lineType: base.lineType ?? 'CENTER',
      cncIntent: 'non-cut',
    };
    return entity;
  }

  switch (rawType) {
    case 'LINE': {
      const x1 = firstNum(record, 10);
      const y1 = firstNum(record, 20);
      const x2 = firstNum(record, 11);
      const y2 = firstNum(record, 21);
      if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) {
        return null;
      }
      const entity: LineEntity & Partial<StyledEntity> = {
        ...base,
        type: 'LINE',
        start: { x: x1, y: y1 },
        end: { x: x2, y: y2 },
      };
      return entity;
    }

    case 'CIRCLE': {
      const cx = firstNum(record, 10);
      const cy = firstNum(record, 20);
      const radius = firstNum(record, 40);
      if (cx === undefined || cy === undefined || radius === undefined || radius <= EPS) {
        return null;
      }
      const entity: CircleEntity & Partial<StyledEntity> = {
        ...base,
        type: 'CIRCLE',
        center: { x: cx, y: cy },
        radius,
      };
      return entity;
    }

    case 'ARC': {
      const cx = firstNum(record, 10);
      const cy = firstNum(record, 20);
      const radius = firstNum(record, 40);
      const sa = firstNum(record, 50);
      const ea = firstNum(record, 51);
      if (
        cx === undefined ||
        cy === undefined ||
        radius === undefined ||
        radius <= EPS ||
        sa === undefined ||
        ea === undefined
      ) {
        return null;
      }
      const entity: ArcEntity & Partial<StyledEntity> = {
        ...base,
        type: 'ARC',
        center: { x: cx, y: cy },
        radius,
        startAngle: normalizeAngle(sa * DEG_TO_RAD),
        endAngle: normalizeAngle(ea * DEG_TO_RAD),
      };
      return entity;
    }

    case 'LWPOLYLINE': {
      const flags = Math.trunc(firstNum(record, 70, 0) ?? 0);
      const closed = (flags & 1) !== 0;
      const vertices: PolylineVertex[] = [];

      let currentVertex: PolylineVertex | null = null;
      for (const tag of record) {
        if (tag.code === 10) {
          if (currentVertex) vertices.push(currentVertex);
          const x = parseNumber(tag.value, 0) ?? 0;
          currentVertex = { x, y: 0 };
        } else if (tag.code === 20 && currentVertex) {
          currentVertex.y = parseNumber(tag.value, 0) ?? 0;
        } else if (tag.code === 42 && currentVertex) {
          const bulge = parseNumber(tag.value, 0) ?? 0;
          if (Math.abs(bulge) > BULGE_EPS) {
            currentVertex.bulge = bulge;
          }
        }
      }
      if (currentVertex) vertices.push(currentVertex);
      if (vertices.length < 2) return null;

      const entity: PolylineEntity & Partial<StyledEntity> = {
        ...base,
        type: 'POLYLINE',
        vertices,
        closed,
      };
      return entity;
    }

    case 'ELLIPSE': {
      const cx = firstNum(record, 10);
      const cy = firstNum(record, 20);
      const mx = firstNum(record, 11);
      const my = firstNum(record, 21);
      const ratio = firstNum(record, 40);
      if (
        cx === undefined ||
        cy === undefined ||
        mx === undefined ||
        my === undefined ||
        ratio === undefined ||
        Math.hypot(mx, my) <= EPS
      ) {
        return null;
      }
      const startParam = firstNum(record, 41, 0) ?? 0;
      const endParam = firstNum(record, 42, TAU) ?? TAU;
      const entity: EllipseCadEntity = {
        ...base,
        type: 'ELLIPSE',
        center: { x: cx, y: cy },
        majorAxis: { x: mx, y: my },
        ratio: Math.max(1e-4, Math.min(1, Math.abs(ratio))),
        startParam,
        endParam,
      };
      return entity;
    }

    case 'SPLINE': {
      const flags = Math.trunc(firstNum(record, 70, 0) ?? 0);
      const closed = (flags & 1) !== 0;
      const degree = Math.max(1, Math.trunc(firstNum(record, 71, 3) ?? 3));

      const controlPoints: Point2D[] = [];
      const fitPoints: Point2D[] = [];
      const knots: number[] = [];
      const weights: number[] = [];

      let curCtrl: Point2D | null = null;
      let curFit: Point2D | null = null;

      for (const tag of record) {
        if (tag.code === 10) {
          if (curCtrl) controlPoints.push(curCtrl);
          curCtrl = { x: parseNumber(tag.value, 0) ?? 0, y: 0 };
        } else if (tag.code === 20 && curCtrl) {
          curCtrl.y = parseNumber(tag.value, 0) ?? 0;
        } else if (tag.code === 11) {
          if (curFit) fitPoints.push(curFit);
          curFit = { x: parseNumber(tag.value, 0) ?? 0, y: 0 };
        } else if (tag.code === 21 && curFit) {
          curFit.y = parseNumber(tag.value, 0) ?? 0;
        } else if (tag.code === 40) {
          const k = parseNumber(tag.value);
          if (k !== undefined) knots.push(k);
        } else if (tag.code === 41) {
          const w = parseNumber(tag.value);
          if (w !== undefined) weights.push(w);
        }
      }
      if (curCtrl) controlPoints.push(curCtrl);
      if (curFit) fitPoints.push(curFit);

      const effectiveControlPoints =
        controlPoints.length >= 2 ? controlPoints : fitPoints.length >= 2 ? fitPoints : [];
      if (effectiveControlPoints.length < 2) return null;

      const entity: SplineCadEntity = {
        ...base,
        type: 'SPLINE',
        degree,
        controlPoints: effectiveControlPoints,
        ...(fitPoints.length >= 2 ? { fitPoints } : {}),
        ...(knots.length > 0 ? { knots } : {}),
        ...(weights.length > 0 ? { weights } : {}),
        closed,
      };
      return entity;
    }

    case 'XLINE':
    case 'RAY': {
      const ox = firstNum(record, 10);
      const oy = firstNum(record, 20);
      const dx = firstNum(record, 11);
      const dy = firstNum(record, 21);
      if (ox === undefined || oy === undefined || dx === undefined || dy === undefined) {
        return null;
      }
      const len = Math.hypot(dx, dy);
      if (len <= EPS) return null;
      const entity: XLineCadEntity | RayCadEntity = {
        ...base,
        type: rawType,
        origin: { x: ox, y: oy },
        direction: { x: dx / len, y: dy / len },
        cncIntent: 'non-cut',
      };
      return entity;
    }

    case 'TEXT': {
      const x10 = firstNum(record, 10, 0) ?? 0;
      const y20 = firstNum(record, 20, 0) ?? 0;
      const x11 = firstNum(record, 11);
      const y21 = firstNum(record, 21);
      const hCode = Math.trunc(firstNum(record, 72, 0) ?? 0);
      const vCode = Math.trunc(firstNum(record, 73, 0) ?? 0);
      const useAlignPt = (hCode !== 0 || vCode !== 0) && x11 !== undefined && y21 !== undefined;
      const position: Point2D = useAlignPt ? { x: x11!, y: y21! } : { x: x10, y: y20 };

      const rawText = firstRawStr(record, 1, '').trim();
      const text = cleanMTextFormatting(rawText);
      if (!text) return null;
      const height = Math.max(0.1, firstNum(record, 40, 2.5) ?? 2.5);
      const rotation = (firstNum(record, 50, 0) ?? 0) * DEG_TO_RAD;
      const hAlign: TextCadEntity['hAlign'] =
        hCode === 1 || hCode === 4 ? 'center' : hCode === 2 ? 'right' : 'left';
      const vAlign: TextCadEntity['vAlign'] =
        vCode === 1 ? 'bottom' : vCode === 2 ? 'middle' : vCode === 3 ? 'top' : 'baseline';
      const style = firstStr(record, 7, 'Standard') || 'Standard';

      const entity: TextCadEntity = {
        ...base,
        type: 'TEXT',
        position,
        text,
        height,
        rotation,
        hAlign,
        vAlign,
        style,
        cncIntent: resolveTextCncIntent(base.layer),
      };
      return entity;
    }

    case 'MTEXT': {
      const x = firstNum(record, 10);
      const y = firstNum(record, 20);
      if (x === undefined || y === undefined) return null;
      // DXF splits long MTEXT across multiple group 3 chunks + final group 1 chunk.
      const chunks = record
        .filter((t) => t.code === 3 || t.code === 1)
        .map((t) => t.rawValue)
        .join('');
      const text = cleanMTextFormatting(chunks).trim();
      if (!text) return null;

      const height = Math.max(0.1, firstNum(record, 40, 2.5) ?? 2.5);
      const rawWidth = firstNum(record, 41, 0) ?? 0;
      const width = rawWidth > 1 ? rawWidth : Math.max(20, height * 12);

      const dirX = firstNum(record, 11);
      const dirY = firstNum(record, 21);
      const rot50 = firstNum(record, 50);
      const rotation =
        dirX !== undefined && dirY !== undefined && Math.hypot(dirX, dirY) > EPS
          ? Math.atan2(dirY, dirX)
          : (rot50 ?? 0) * DEG_TO_RAD;

      const rawAtt = Math.trunc(firstNum(record, 71, 1) ?? 1);
      const attachment = (
        rawAtt >= 1 && rawAtt <= 9 ? rawAtt : 1
      ) as MTextCadEntity['attachment'];
      const lineSpacing = firstNum(record, 44, 1.35) ?? 1.35;
      const style = firstStr(record, 7, 'Standard') || 'Standard';

      const entity: MTextCadEntity = {
        ...base,
        type: 'MTEXT',
        position: { x, y },
        text,
        height,
        width,
        rotation,
        attachment,
        lineSpacing,
        style,
        cncIntent: resolveTextCncIntent(base.layer),
      };
      return entity;
    }

    case 'DIMENSION': {
      const flags = Math.trunc(firstNum(record, 70, 0) ?? 0);
      const dimCode = flags & 0x0f;
      const kind: DimensionCadEntity['kind'] =
        dimCode === 1
          ? 'aligned'
          : dimCode === 2 || dimCode === 5
            ? 'angular'
            : dimCode === 3
              ? 'diameter'
              : dimCode === 4
                ? 'radius'
                : dimCode === 6
                  ? 'ordinate'
                  : 'linear';

      const p10: Point2D = {
        x: firstNum(record, 10, 0) ?? 0,
        y: firstNum(record, 20, 0) ?? 0,
      };
      const p11: Point2D = {
        x: firstNum(record, 11, p10.x) ?? p10.x,
        y: firstNum(record, 21, p10.y) ?? p10.y,
      };
      const p13: Point2D | undefined =
        firstNum(record, 13) !== undefined
          ? { x: firstNum(record, 13, 0)!, y: firstNum(record, 23, 0)! }
          : undefined;
      const p14: Point2D | undefined =
        firstNum(record, 14) !== undefined
          ? { x: firstNum(record, 14, 0)!, y: firstNum(record, 24, 0)! }
          : undefined;
      const p15: Point2D | undefined =
        firstNum(record, 15) !== undefined
          ? { x: firstNum(record, 15, 0)!, y: firstNum(record, 25, 0)! }
          : undefined;

      let defPoint1: Point2D = p13 ?? p10;
      let defPoint2: Point2D | undefined = p14;
      let defPoint3: Point2D | undefined;
      let textPosition: Point2D = p11;

      if (kind === 'radius') {
        defPoint1 = p10;
        defPoint2 = p15 ?? p11;
      } else if (kind === 'diameter') {
        defPoint1 = p15 ?? p10;
        defPoint2 = p10;
        defPoint3 = {
          x: (defPoint1.x + defPoint2.x) * 0.5,
          y: (defPoint1.y + defPoint2.y) * 0.5,
        };
      } else if (kind === 'angular') {
        defPoint1 = p15 ?? p10;
        defPoint2 = p13 ?? p10;
        defPoint3 = p14 ?? p11;
      } else if (kind === 'ordinate') {
        defPoint1 = p13 ?? p10;
        defPoint2 = p10;
        textPosition = p14 ?? p11;
      }

      const rawOverride = firstRawStr(record, 1, '').trim();
      const textOverride =
        rawOverride && rawOverride !== '<>' ? cleanMTextFormatting(rawOverride) : undefined;
      const measurement = firstNum(record, 42);
      const rot50 = firstNum(record, 50);
      const rotation =
        kind === 'ordinate'
          ? (flags & 64) !== 0
            ? 0
            : Math.PI / 2
          : rot50 !== undefined
            ? rot50 * DEG_TO_RAD
            : undefined;
      const style = firstStr(record, 3, 'ISO-25') || 'ISO-25';

      const entity: DimensionCadEntity = {
        ...base,
        type: 'DIMENSION',
        kind,
        defPoint1,
        ...(defPoint2 ? { defPoint2 } : {}),
        ...(defPoint3 ? { defPoint3 } : {}),
        textPosition,
        ...(textOverride ? { textOverride } : {}),
        ...(measurement !== undefined ? { measurement } : {}),
        ...(rotation !== undefined ? { rotation } : {}),
        style,
        cncIntent: 'non-cut',
      };
      return entity;
    }

    case 'LEADER':
    case 'MULTILEADER':
    case 'MLEADER': {
      const vertices: Point2D[] = [];
      let curPt: Point2D | null = null;
      for (const tag of record) {
        if (tag.code === 10) {
          if (curPt) vertices.push(curPt);
          curPt = { x: parseNumber(tag.value, 0) ?? 0, y: 0 };
        } else if (tag.code === 20 && curPt) {
          curPt.y = parseNumber(tag.value, 0) ?? 0;
        }
      }
      if (curPt) vertices.push(curPt);
      if (vertices.length < 2) return null;

      const rawText =
        firstRawStr(record, 304) || firstRawStr(record, 1) || firstRawStr(record, 302) || 'NOTE';
      const text = cleanMTextFormatting(rawText).trim() || 'NOTE';
      const last = vertices[vertices.length - 1];
      const textPosition: Point2D = {
        x: firstNum(record, 12, last.x) ?? last.x,
        y: firstNum(record, 22, last.y) ?? last.y,
      };
      const height = Math.max(0.1, firstNum(record, 40, 2.5) ?? 2.5);
      const arrowSize = firstNum(record, 41, height) ?? height;

      const entity: MLeaderCadEntity = {
        ...base,
        type: 'MLEADER',
        vertices,
        text,
        textPosition,
        height,
        arrowSize,
        cncIntent: 'non-cut',
      };
      return entity;
    }

    case 'HATCH': {
      const loops = parseHatchLoops(record);
      if (loops.length === 0) return null;
      const pattern = firstStr(record, 2, 'SOLID') || 'SOLID';
      const solid = (firstNum(record, 70, 0) ?? 0) === 1 || pattern.toUpperCase() === 'SOLID';
      const associative = (firstNum(record, 71, 0) ?? 0) === 1;
      const scale = Math.max(0.05, firstNum(record, 41, 1) ?? 1);
      const angle = (firstNum(record, 52, 0) ?? 0) * DEG_TO_RAD;

      const entity: HatchCadEntity = {
        ...base,
        type: 'HATCH',
        pattern,
        scale,
        angle,
        loops,
        associative,
        solid,
        cncIntent: 'non-cut',
      };
      return entity;
    }

    case 'INSERT': {
      const blockName = firstStr(record, 2).trim();
      const x = firstNum(record, 10);
      const y = firstNum(record, 20);
      if (!blockName || x === undefined || y === undefined) return null;
      const scaleX = firstNum(record, 41, 1) ?? 1;
      const scaleY = firstNum(record, 42, 1) ?? 1;
      const rotation = normalizeAngle((firstNum(record, 50, 0) ?? 0) * DEG_TO_RAD);

      const entity: InsertCadEntity = {
        ...base,
        type: 'INSERT',
        blockName,
        position: { x, y },
        scaleX: Math.abs(scaleX) > 1e-6 ? scaleX : 1,
        scaleY: Math.abs(scaleY) > 1e-6 ? scaleY : 1,
        rotation,
      };
      return entity;
    }

    default:
      return null;
  }
}

function parseEntityRecordStream(
  records: readonly RawTag[][],
  usedIds: Set<string>,
  inventoryCounts: Record<string, number> | null,
  unsupportedCounts: Record<string, number>,
  preservedRawEntities: string[],
  warnings: string[]
): AnyCadEntity[] {
  const entities: AnyCadEntity[] = [];

  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    if (record.length === 0 || record[0].code !== 0) continue;
    const rawType = record[0].value.toUpperCase();

    if (rawType === 'VERTEX' || rawType === 'SEQEND' || rawType === 'ATTRIB') {
      continue;
    }

    if (inventoryCounts) {
      inventoryCounts[rawType] = (inventoryCounts[rawType] ?? 0) + 1;
    }

    // Legacy R12 POLYLINE + VERTEX + SEQEND
    if (rawType === 'POLYLINE') {
      const flags = Math.trunc(firstNum(record, 70, 0) ?? 0);
      const bundle: RawTag[] = [...record];
      const vertices: PolylineVertex[] = [];

      let j = i + 1;
      while (j < records.length) {
        const sub = records[j];
        const subType = sub[0]?.value.toUpperCase();
        bundle.push(...sub);
        if (subType === 'SEQEND') {
          break;
        }
        if (subType === 'VERTEX') {
          const vFlags = Math.trunc(firstNum(sub, 70, 0) ?? 0);
          // Skip spline frame control points (bit 16)
          if ((vFlags & 16) === 0) {
            const vx = firstNum(sub, 10);
            const vy = firstNum(sub, 20);
            if (vx !== undefined && vy !== undefined) {
              const bulge = firstNum(sub, 42, 0) ?? 0;
              vertices.push(
                Math.abs(bulge) > BULGE_EPS ? { x: vx, y: vy, bulge } : { x: vx, y: vy }
              );
            }
          }
        }
        j++;
      }
      i = Math.min(j, records.length - 1);

      const is3dOrMesh = (flags & (8 | 16 | 64)) !== 0;
      if (is3dOrMesh || vertices.length < 2) {
        unsupportedCounts[rawType] = (unsupportedCounts[rawType] ?? 0) + 1;
        preservedRawEntities.push(serializeRawTags(bundle));
        warnings.push(`Giữ nguyên bản ghi ${rawType} (3D/mesh hoặc < 2 đỉnh) dưới dạng passthrough.`);
        continue;
      }

      const base = parseCommonEntityBase(record, usedIds);
      const poly: PolylineEntity & Partial<StyledEntity> = {
        ...base,
        type: 'POLYLINE',
        vertices,
        closed: (flags & 1) !== 0,
      };
      entities.push(poly);
      continue;
    }

    // INSERT with optional ATTRIB + SEQEND sequence
    if (rawType === 'INSERT') {
      const parsed = parseSingleEntityRecord(record, usedIds);
      const hasAttribs = (firstNum(record, 66, 0) ?? 0) === 1;
      const attributes: Record<string, string> = {};

      if (hasAttribs) {
        let j = i + 1;
        while (j < records.length) {
          const sub = records[j];
          const subType = sub[0]?.value.toUpperCase();
          if (subType === 'SEQEND') {
            i = j;
            break;
          }
          if (subType === 'ATTRIB') {
            const tag = firstStr(sub, 2).trim();
            const val = firstRawStr(sub, 1).trim();
            if (tag) attributes[tag] = val;
            i = j;
          } else {
            break;
          }
          j++;
        }
      }

      if (parsed && parsed.type === 'INSERT') {
        if (Object.keys(attributes).length > 0) {
          parsed.attributes = attributes;
        }
        entities.push(parsed);
        continue;
      }
    }

    const parsed = parseSingleEntityRecord(record, usedIds);
    if (parsed) {
      entities.push(parsed);
    } else {
      unsupportedCounts[rawType] = (unsupportedCounts[rawType] ?? 0) + 1;
      preservedRawEntities.push(serializeRawTags(record));
    }
  }

  return entities;
}

/**
 * Forgiving DXF intake parser accepting `AC1009 (R12)` through `AC1032 (2018+)`.
 *
 * - Rejects malformed/truncated DXFs failing structural framing (`ENDSEC` / `EOF`).
 * - Parses `HEADER`, `TABLES` (`LAYER`, `LTYPE`), `BLOCKS`, and all 16 supported 2D entity kinds.
 * - Preserves unsupported/3D/proxy entities and extra sections (`CLASSES`, `OBJECTS`,
 *   `THUMBNAILIMAGE`) opaquely in `dxfMeta` for lossless Save/Export round-tripping.
 */
export function inspectForgivingDxf(content: string): ForgivingDxfInspectResult {
  const emptyInventory: DxfInventory = { version: '', units: null, counts: {} };

  const tokenized = tokenizeDxfWithFramingGuard(content);
  if (!tokenized.ok) {
    return {
      ok: false,
      framingError: true,
      issues: ['DXF framing không hợp lệ (thiếu ENDSEC hoặc EOF).'],
      inventory: emptyInventory,
      entities: [],
      layerDoc: null,
      auxDoc: null,
      dxfMeta: null,
    };
  }

  const tags = tokenized.tags;
  const sections = new Map<string, RawTag[]>();
  const sectionOrder: string[] = [];

  let i = 0;
  while (i < tags.length && !(tags[i].code === 0 && tags[i].value.toUpperCase() === 'EOF')) {
    if (
      tags[i].code !== 0 ||
      tags[i].value.toUpperCase() !== 'SECTION' ||
      tags[i + 1]?.code !== 2
    ) {
      return {
        ok: false,
        framingError: true,
        issues: ['DXF framing không hợp lệ (thiếu ENDSEC hoặc EOF).'],
        inventory: emptyInventory,
        entities: [],
        layerDoc: null,
        auxDoc: null,
        dxfMeta: null,
      };
    }

    const secName = tags[i + 1].value.toUpperCase();
    const begin = i + 2;
    i = begin;
    while (i < tags.length && !(tags[i].code === 0 && tags[i].value.toUpperCase() === 'ENDSEC')) {
      if (
        tags[i].code === 0 &&
        ['SECTION', 'EOF'].includes(tags[i].value.toUpperCase())
      ) {
        return {
          ok: false,
          framingError: true,
          issues: ['DXF framing không hợp lệ (thiếu ENDSEC hoặc EOF).'],
          inventory: emptyInventory,
          entities: [],
          layerDoc: null,
          auxDoc: null,
          dxfMeta: null,
        };
      }
      i++;
    }

    if (i >= tags.length || tags[i].code !== 0 || tags[i].value.toUpperCase() !== 'ENDSEC') {
      return {
        ok: false,
        framingError: true,
        issues: ['DXF framing không hợp lệ (thiếu ENDSEC hoặc EOF).'],
        inventory: emptyInventory,
        entities: [],
        layerDoc: null,
        auxDoc: null,
        dxfMeta: null,
      };
    }

    sections.set(secName, tags.slice(begin, i));
    sectionOrder.push(secName);
    i++; // consume ENDSEC
  }

  if (
    sectionOrder.length === 0 ||
    i !== tags.length - 1 ||
    tags[i]?.code !== 0 ||
    tags[i]?.value.toUpperCase() !== 'EOF'
  ) {
    return {
      ok: false,
      framingError: true,
      issues: ['DXF framing không hợp lệ (thiếu ENDSEC hoặc EOF).'],
      inventory: emptyInventory,
      entities: [],
      layerDoc: null,
      auxDoc: null,
      dxfMeta: null,
    };
  }

  const warnings: string[] = [];
  const unsupportedCounts: Record<string, number> = {};
  const preservedRawEntities: string[] = [];
  const preservedSections: Record<string, string> = {};

  // 1. Parse HEADER section
  let version = '';
  let insunits: number | null = null;
  let clayer = '0';
  let mirrtext: 0 | 1 = 0;
  let plinegen = 1;

  const headerTags = sections.get('HEADER') ?? [];
  for (let h = 0; h < headerTags.length; h++) {
    if (headerTags[h].code !== 9) continue;
    const varName = headerTags[h].value.toUpperCase();
    const valTag = headerTags[h + 1];
    if (!valTag || valTag.code === 9) continue;

    if (varName === '$ACADVER') {
      version = valTag.value.toUpperCase();
    } else if (varName === '$INSUNITS') {
      insunits = parseNumber(valTag.value) ?? null;
    } else if (varName === '$CLAYER') {
      clayer = valTag.value || '0';
    } else if (varName === '$MIRRTEXT') {
      mirrtext = parseNumber(valTag.value, 0) === 1 ? 1 : 0;
    } else if (varName === '$PLINEGEN') {
      plinegen = parseNumber(valTag.value, 1) === 0 ? 0 : 1;
    }
  }

  if (!version) {
    version = 'AC1009';
    warnings.push('Không tìm thấy $ACADVER — tự động xử lý theo hồ sơ tương thích R12 (AC1009).');
  }

  let unit: UnitsConfig['unit'] = 'mm';
  if (insunits === 4) {
    unit = 'mm';
  } else if (insunits === 1) {
    unit = 'inch';
    warnings.push('Bản vẽ dùng đơn vị Inch ($INSUNITS = 1); có thể quy đổi sang mm (×25.4) trong hộp thoại Units.');
  } else if (insunits === 0 || insunits === null) {
    unit = 'unitless';
    warnings.push('Thiếu hoặc không xác định $INSUNITS (Unitless) — tạm hiển thị theo tỉ lệ 1:1 mm.');
  } else {
    unit = 'unitless';
    warnings.push(`$INSUNITS = ${insunits} không phải mm/inch chuẩn — nạp ở chế độ Unitless.`);
  }

  // 2. Parse TABLES section (LAYER & LTYPE)
  const layersMap = new Map<string, CadLayer>();
  const lineTypesFound = new Set<string>(['Continuous']);
  const tableTags = sections.get('TABLES') ?? [];

  for (let t = 0; t < tableTags.length; t++) {
    if (tableTags[t].code !== 0 || tableTags[t].value.toUpperCase() !== 'TABLE') continue;
    const tableName = tableTags[t + 1]?.code === 2 ? tableTags[t + 1].value.toUpperCase() : '';
    let endTab = t + 1;
    while (
      endTab < tableTags.length &&
      !(tableTags[endTab].code === 0 && tableTags[endTab].value.toUpperCase() === 'ENDTAB')
    ) {
      endTab++;
    }

    const bodyRecords = splitRecordsByCode0(tableTags.slice(t + 2, endTab));
    if (tableName === 'LAYER') {
      for (const rec of bodyRecords) {
        if (rec[0]?.value.toUpperCase() !== 'LAYER') continue;
        const name = firstStr(rec, 2).trim();
        if (!name) continue;
        const flags = Math.trunc(firstNum(rec, 70, 0) ?? 0);
        const rawAci = firstNum(rec, 62, 7) ?? 7;
        const rgb420 = firstNum(rec, 420);
        const on = rawAci >= 0;
        const color = resolveDxfColorValue(Math.abs(rawAci), rgb420, false);
        const lineType = normalizeDxfLinetypeName(firstStr(rec, 6, 'CONTINUOUS'), false);
        const lineWeight = readLineWeight(firstNum(rec, 370), false) ?? '0.25';
        layersMap.set(name, {
          id: name,
          name,
          color,
          lineType,
          lineWeight,
          on,
          frozen: (flags & 1) !== 0,
          locked: (flags & 4) !== 0,
          external: name.includes('|'),
          reserved: ['0', 'defpoints'].includes(name.toLowerCase()),
        });
      }
    } else if (tableName === 'LTYPE') {
      for (const rec of bodyRecords) {
        if (rec[0]?.value.toUpperCase() !== 'LTYPE') continue;
        const name = firstStr(rec, 2).trim();
        if (name) {
          lineTypesFound.add(normalizeDxfLinetypeName(name, false));
        }
      }
    }

    t = endTab;
  }

  if (!layersMap.has('0')) {
    layersMap.set('0', {
      id: '0',
      name: '0',
      color: '#ffffff',
      lineType: 'Continuous',
      lineWeight: '0.25',
      on: true,
      frozen: false,
      locked: false,
      external: false,
      reserved: true,
    });
  }

  const usedIds = new Set<string>();

  // 3. Parse BLOCKS section
  const blocksMap = new Map<string, BlockDefinition>();
  const blockSectionTags = sections.get('BLOCKS') ?? [];
  const blockRecords = splitRecordsByCode0(blockSectionTags);

  for (let b = 0; b < blockRecords.length; b++) {
    const rec = blockRecords[b];
    if (rec[0]?.value.toUpperCase() !== 'BLOCK') continue;
    const blockName = firstStr(rec, 2).trim();
    const basePoint: Point2D = {
      x: firstNum(rec, 10, 0) ?? 0,
      y: firstNum(rec, 20, 0) ?? 0,
    };

    const innerRecords: RawTag[][] = [];
    let endIdx = b + 1;
    while (endIdx < blockRecords.length) {
      if (blockRecords[endIdx][0]?.value.toUpperCase() === 'ENDBLK') {
        break;
      }
      innerRecords.push(blockRecords[endIdx]);
      endIdx++;
    }
    b = endIdx;

    if (!blockName) continue;
    const lowerName = blockName.toLowerCase();
    // Skip AutoCAD internal Model/Paper space pseudo-blocks.
    if (lowerName.startsWith('*model_space') || lowerName.startsWith('*paper_space')) {
      continue;
    }

    const blockEntities = parseEntityRecordStream(
      innerRecords,
      usedIds,
      null,
      unsupportedCounts,
      preservedRawEntities,
      warnings
    );

    blocksMap.set(blockName, {
      name: blockName,
      basePoint,
      entities: blockEntities,
    });
  }

  // 4. Parse ENTITIES section
  const inventoryCounts: Record<string, number> = {};
  const entityRecords = splitRecordsByCode0(sections.get('ENTITIES') ?? []);
  const entities = parseEntityRecordStream(
    entityRecords,
    usedIds,
    inventoryCounts,
    unsupportedCounts,
    preservedRawEntities,
    warnings
  );

  // Auto-register any entity/block layer missing from TABLES
  const ensureLayerExists = (layerName: string) => {
    if (!layerName || layersMap.has(layerName)) return;
    layersMap.set(layerName, {
      id: layerName,
      name: layerName,
      color: '#ffffff',
      lineType: 'Continuous',
      lineWeight: '0.25',
      on: true,
      frozen: false,
      locked: false,
      external: layerName.includes('|'),
      reserved: ['0', 'defpoints'].includes(layerName.toLowerCase()),
    });
  };
  for (const e of entities) ensureLayerExists(e.layer);
  for (const block of blocksMap.values()) {
    for (const child of block.entities) ensureLayerExists(child.layer);
  }

  // 5. Preserve non-standard / opaque sections verbatim (`CLASSES`, `OBJECTS`, `THUMBNAILIMAGE`, etc.)
  const standardSections = new Set(['HEADER', 'TABLES', 'BLOCKS', 'ENTITIES']);
  for (const secName of sectionOrder) {
    if (standardSections.has(secName)) continue;
    const secTags = sections.get(secName);
    if (!secTags) continue;
    preservedSections[secName] =
      `0\nSECTION\n2\n${secName}\n` + serializeRawTags(secTags, '\n') + `0\nENDSEC\n`;
  }

  const unsupportedSummary = Object.entries(unsupportedCounts);
  if (unsupportedSummary.length > 0) {
    const label = unsupportedSummary.map(([k, v]) => `${k}×${v}`).join(', ');
    warnings.push(
      `Đã bảo toàn ${preservedRawEntities.length} đối tượng DXF nâng cao/3D (${label}) trong bộ đệm passthrough.`
    );
  }

  const currentLayer = layersMap.has(clayer) ? clayer : '0';
  const layerDoc: LayerDocument = {
    layers: layersMap,
    current: currentLayer,
    defaults: {
      color: 'ByLayer',
      lineType: 'ByLayer',
      lineWeight: 'ByLayer',
    },
    revision: 0,
  };

  const dxfMeta: ForgivingDxfExtendedMeta = {
    version,
    unsupportedCounts,
    warnings,
    preservedRawEntities,
    ...(Object.keys(preservedSections).length > 0 ? { preservedSections } : {}),
    insunits,
    lineTypes: Array.from(lineTypesFound),
    plinegen,
  };

  const cncIntents = new Map<string, 'cut' | 'etch' | 'non-cut'>();
  for (const e of entities) {
    if ('cncIntent' in e && e.cncIntent) {
      cncIntents.set(e.id, e.cncIntent);
    }
  }

  const auxDoc = nextCadAuxRevision({
    blocks: blocksMap,
    units: {
      unit,
      precision: 2,
      mirrtext,
    },
    dxfMeta,
    cncIntents,
  });

  return {
    ok: true,
    framingError: false,
    issues: [],
    inventory: {
      version,
      units: insunits,
      counts: inventoryCounts,
    },
    entities,
    layerDoc,
    auxDoc,
    dxfMeta,
  };
}

// ============================================================================
// 4. Round-Trip Forgiving DXF Writer (`writeForgivingDxf`)
// ============================================================================

function formatTags(items: readonly (string | number)[], nl = '\n'): string {
  return items.join(nl) + nl;
}

function buildColorGroupTags(
  color: string | undefined,
  allowInherit: boolean,
  layerOn = true
): (string | number)[] {
  const raw = (color ?? (allowInherit ? 'ByLayer' : '#ffffff')).trim();
  const lower = raw.toLowerCase();
  if (allowInherit && lower === 'bylayer') return [62, 256];
  if (allowInherit && lower === 'byblock') return [62, 0];

  const aci = hexToNearestAci(raw);
  const signedAci = layerOn ? aci : -aci;
  const trueColor = hexToTrueColor(raw);
  const exactStandard =
    aci >= 1 && aci <= 9 && ACI_PALETTE[aci].toLowerCase() === lower;

  if (trueColor !== null && !exactStandard) {
    return [62, signedAci, 420, trueColor];
  }
  return [62, signedAci];
}

function resolveLayerNameForExport(layerId: string, layerDoc: LayerDocument): string {
  return layerDoc.layers.get(layerId)?.name ?? (layerId || '0');
}

function serializeEntityForDxf(
  entity: AnyCadEntity,
  allocateHandle: () => string,
  layerDoc: LayerDocument,
  nl = '\n'
): string {
  const h = allocateHandle();
  const layerName = resolveLayerNameForExport(entity.layer, layerDoc);
  const styled = entity as StyledEntity;
  const lineType = (styled.lineType ?? 'ByLayer').toUpperCase();
  const colorTags = buildColorGroupTags(entity.color, true, true);
  const weightTag = [370, writeLineWeight(styled.lineWeight, true)];
  const visTags = entity.visible ? [] : [60, 1];

  const commonHeader = (dxfType: string, subclass: string): (string | number)[] => [
    0,
    dxfType,
    5,
    h,
    100,
    'AcDbEntity',
    8,
    layerName,
    ...colorTags,
    6,
    lineType,
    ...weightTag,
    ...visTags,
    100,
    subclass,
  ];

  switch (entity.type) {
    case 'LINE':
      return formatTags(
        [
          ...commonHeader('LINE', 'AcDbLine'),
          10,
          entity.start.x,
          20,
          entity.start.y,
          30,
          0,
          11,
          entity.end.x,
          21,
          entity.end.y,
          31,
          0,
        ],
        nl
      );

    case 'CIRCLE':
      return formatTags(
        [
          ...commonHeader('CIRCLE', 'AcDbCircle'),
          10,
          entity.center.x,
          20,
          entity.center.y,
          30,
          0,
          40,
          entity.radius,
        ],
        nl
      );

    case 'ARC':
      return formatTags(
        [
          ...commonHeader('ARC', 'AcDbCircle'),
          10,
          entity.center.x,
          20,
          entity.center.y,
          30,
          0,
          40,
          entity.radius,
          100,
          'AcDbArc',
          50,
          normalizeAngle(entity.startAngle) * RAD_TO_DEG,
          51,
          normalizeAngle(entity.endAngle) * RAD_TO_DEG,
        ],
        nl
      );

    case 'POLYLINE': {
      // Bit 1 = closed, Bit 128 = PLINEGEN (continuous linetype across vertices)
      const flag70 = (entity.closed ? 1 : 0) | 128;
      const tags: (string | number)[] = [
        ...commonHeader('LWPOLYLINE', 'AcDbPolyline'),
        90,
        entity.vertices.length,
        70,
        flag70,
      ];
      for (const v of entity.vertices) {
        tags.push(10, v.x, 20, v.y);
        if (v.bulge !== undefined && Number.isFinite(v.bulge) && Math.abs(v.bulge) > BULGE_EPS) {
          tags.push(42, v.bulge);
        }
      }
      return formatTags(tags, nl);
    }

    case 'ELLIPSE':
      return formatTags(
        [
          ...commonHeader('ELLIPSE', 'AcDbEllipse'),
          10,
          entity.center.x,
          20,
          entity.center.y,
          30,
          0,
          11,
          entity.majorAxis.x,
          21,
          entity.majorAxis.y,
          31,
          0,
          40,
          entity.ratio,
          41,
          entity.startParam,
          42,
          entity.endParam,
        ],
        nl
      );

    case 'SPLINE': {
      const flag70 = entity.closed ? 1 : 8;
      const tags: (string | number)[] = [
        ...commonHeader('SPLINE', 'AcDbSpline'),
        70,
        flag70,
        71,
        entity.degree,
        72,
        entity.knots?.length ?? 0,
        73,
        entity.controlPoints.length,
        74,
        entity.fitPoints?.length ?? 0,
      ];
      for (const k of entity.knots ?? []) tags.push(40, k);
      for (const w of entity.weights ?? []) tags.push(41, w);
      for (const cp of entity.controlPoints) tags.push(10, cp.x, 20, cp.y, 30, 0);
      for (const fp of entity.fitPoints ?? []) tags.push(11, fp.x, 21, fp.y, 31, 0);
      return formatTags(tags, nl);
    }

    case 'XLINE':
    case 'RAY':
      return formatTags(
        [
          ...commonHeader(entity.type, entity.type === 'XLINE' ? 'AcDbXline' : 'AcDbRay'),
          10,
          entity.origin.x,
          20,
          entity.origin.y,
          30,
          0,
          11,
          entity.direction.x,
          21,
          entity.direction.y,
          31,
          0,
        ],
        nl
      );

    case 'TEXT': {
      const hCode =
        entity.hAlign === 'center' ? 1 : entity.hAlign === 'right' ? 2 : 0;
      const vCode =
        entity.vAlign === 'bottom'
          ? 1
          : entity.vAlign === 'middle'
            ? 2
            : entity.vAlign === 'top'
              ? 3
              : 0;
      return formatTags(
        [
          ...commonHeader('TEXT', 'AcDbText'),
          10,
          entity.position.x,
          20,
          entity.position.y,
          30,
          0,
          40,
          entity.height,
          1,
          entity.text.replace(/\r?\n/g, ' '),
          50,
          entity.rotation * RAD_TO_DEG,
          7,
          entity.style ?? 'Standard',
          72,
          hCode,
          11,
          entity.position.x,
          21,
          entity.position.y,
          31,
          0,
          100,
          'AcDbText',
          73,
          vCode,
        ],
        nl
      );
    }

    case 'MTEXT': {
      const encodedText = entity.text.replace(/\r?\n/g, '\\P');
      const tags: (string | number)[] = [
        ...commonHeader('MTEXT', 'AcDbMText'),
        10,
        entity.position.x,
        20,
        entity.position.y,
        30,
        0,
        40,
        entity.height,
        41,
        entity.width,
        71,
        entity.attachment ?? 1,
        72,
        5,
      ];
      // Split long strings into 250-char group 3 chunks + final group 1 chunk per DXF spec.
      let remaining = encodedText;
      while (remaining.length > 250) {
        tags.push(3, remaining.slice(0, 250));
        remaining = remaining.slice(250);
      }
      tags.push(
        1,
        remaining,
        7,
        entity.style ?? 'Standard',
        50,
        entity.rotation * RAD_TO_DEG,
        44,
        entity.lineSpacing ?? 1.35
      );
      return formatTags(tags, nl);
    }

    case 'DIMENSION': {
      let dimCode = 0;
      if (entity.kind === 'aligned') dimCode = 1;
      else if (entity.kind === 'angular') dimCode = 5;
      else if (entity.kind === 'diameter') dimCode = 3;
      else if (entity.kind === 'radius') dimCode = 4;
      else if (entity.kind === 'ordinate') {
        const isY =
          entity.rotation !== undefined &&
          Math.abs(Math.sin(entity.rotation)) > Math.abs(Math.cos(entity.rotation));
        dimCode = 6 | (isY ? 0 : 64);
      }

      const tags: (string | number)[] = [
        ...commonHeader('DIMENSION', 'AcDbDimension'),
        3,
        entity.style ?? 'ISO-25',
        70,
        dimCode | 32,
        11,
        entity.textPosition.x,
        21,
        entity.textPosition.y,
        31,
        0,
        1,
        entity.textOverride ?? '<>',
      ];
      if (entity.measurement !== undefined) {
        tags.push(42, entity.measurement);
      }

      if (entity.kind === 'linear' || entity.kind === 'aligned') {
        tags.push(
          10,
          entity.textPosition.x,
          20,
          entity.textPosition.y,
          30,
          0,
          100,
          'AcDbAlignedDimension',
          13,
          entity.defPoint1.x,
          23,
          entity.defPoint1.y,
          33,
          0,
          14,
          (entity.defPoint2 ?? entity.defPoint1).x,
          24,
          (entity.defPoint2 ?? entity.defPoint1).y,
          34,
          0
        );
        if (entity.kind === 'linear' && entity.rotation !== undefined) {
          tags.push(50, entity.rotation * RAD_TO_DEG, 100, 'AcDbRotatedDimension');
        }
      } else if (entity.kind === 'radius') {
        const rim = entity.defPoint2 ?? entity.textPosition;
        tags.push(
          10,
          entity.defPoint1.x,
          20,
          entity.defPoint1.y,
          30,
          0,
          100,
          'AcDbRadialDimension',
          15,
          rim.x,
          25,
          rim.y,
          35,
          0
        );
      } else if (entity.kind === 'diameter') {
        const p2 = entity.defPoint2 ?? entity.textPosition;
        tags.push(
          10,
          p2.x,
          20,
          p2.y,
          30,
          0,
          100,
          'AcDbDiametricDimension',
          15,
          entity.defPoint1.x,
          25,
          entity.defPoint1.y,
          35,
          0
        );
      } else if (entity.kind === 'angular') {
        const r1 = entity.defPoint2 ?? entity.textPosition;
        const r2 = entity.defPoint3 ?? entity.textPosition;
        tags.push(
          10,
          entity.textPosition.x,
          20,
          entity.textPosition.y,
          30,
          0,
          100,
          'AcDb3PointAngularDimension',
          13,
          r1.x,
          23,
          r1.y,
          33,
          0,
          14,
          r2.x,
          24,
          r2.y,
          34,
          0,
          15,
          entity.defPoint1.x,
          25,
          entity.defPoint1.y,
          35,
          0
        );
      } else if (entity.kind === 'ordinate') {
        const datum = entity.defPoint2 ?? { x: 0, y: 0 };
        tags.push(
          10,
          datum.x,
          20,
          datum.y,
          30,
          0,
          100,
          'AcDbOrdinateDimension',
          13,
          entity.defPoint1.x,
          23,
          entity.defPoint1.y,
          33,
          0,
          14,
          entity.textPosition.x,
          24,
          entity.textPosition.y,
          34,
          0
        );
      }

      return formatTags(tags, nl);
    }

    case 'MLEADER': {
      const tags: (string | number)[] = [
        ...commonHeader('MULTILEADER', 'AcDbMLeader'),
        40,
        entity.height,
        41,
        entity.arrowSize ?? entity.height,
        12,
        entity.textPosition.x,
        22,
        entity.textPosition.y,
        32,
        0,
        304,
        entity.text.replace(/\r?\n/g, '\\P'),
      ];
      for (const pt of entity.vertices) {
        tags.push(10, pt.x, 20, pt.y, 30, 0);
      }
      return formatTags(tags, nl);
    }

    case 'HATCH': {
      const tags: (string | number)[] = [
        ...commonHeader('HATCH', 'AcDbHatch'),
        10,
        0,
        20,
        0,
        30,
        0,
        210,
        0,
        220,
        0,
        230,
        1,
        2,
        entity.pattern,
        70,
        entity.solid || entity.pattern.toUpperCase() === 'SOLID' ? 1 : 0,
        71,
        entity.associative ? 1 : 0,
        91,
        entity.loops.length,
      ];
      for (const loop of entity.loops) {
        const hasBulge = loop.vertices.some(
          (v) => v.bulge !== undefined && Math.abs(v.bulge) > BULGE_EPS
        );
        tags.push(92, 2, 72, hasBulge ? 1 : 0, 73, loop.closed ? 1 : 0, 93, loop.vertices.length);
        for (const v of loop.vertices) {
          tags.push(10, v.x, 20, v.y);
          if (hasBulge) {
            tags.push(42, v.bulge ?? 0);
          }
        }
        tags.push(97, 0);
      }
      tags.push(75, 0, 76, 1, 52, entity.angle * RAD_TO_DEG, 41, entity.scale, 98, 0);
      return formatTags(tags, nl);
    }

    case 'INSERT': {
      const attrEntries = entity.attributes ? Object.entries(entity.attributes) : [];
      const tags: (string | number)[] = [
        ...commonHeader('INSERT', 'AcDbBlockReference'),
        ...(attrEntries.length > 0 ? [66, 1] : []),
        2,
        entity.blockName,
        10,
        entity.position.x,
        20,
        entity.position.y,
        30,
        0,
        41,
        entity.scaleX,
        42,
        entity.scaleY,
        43,
        1,
        50,
        normalizeAngle(entity.rotation) * RAD_TO_DEG,
      ];
      let out = formatTags(tags, nl);
      if (attrEntries.length > 0) {
        for (const [k, v] of attrEntries) {
          out += formatTags(
            [
              0,
              'ATTRIB',
              5,
              allocateHandle(),
              100,
              'AcDbEntity',
              8,
              layerName,
              100,
              'AcDbText',
              10,
              entity.position.x,
              20,
              entity.position.y,
              30,
              0,
              40,
              2.5,
              1,
              v,
              100,
              'AcDbAttribute',
              2,
              k,
              70,
              0,
            ],
            nl
          );
        }
        out += formatTags([0, 'SEQEND', 5, allocateHandle(), 100, 'AcDbEntity', 8, layerName], nl);
      }
      return out;
    }

    case 'CENTERMARK':
      return formatTags(
        [
          ...commonHeader('POINT', 'AcDbPoint'),
          10,
          entity.center.x,
          20,
          entity.center.y,
          30,
          0,
          1001,
          'SMARTCUT_CENTERMARK',
          1040,
          entity.radius,
          1040,
          entity.crossSize ?? Math.max(2, entity.radius * 0.2),
          1040,
          entity.extension ?? 2.5,
        ],
        nl
      );

    case 'CENTERLINE':
      return formatTags(
        [
          ...commonHeader('LINE', 'AcDbLine'),
          10,
          entity.start.x,
          20,
          entity.start.y,
          30,
          0,
          11,
          entity.end.x,
          21,
          entity.end.y,
          31,
          0,
          1001,
          'SMARTCUT_CENTERLINE',
          1040,
          entity.extension ?? 2.5,
        ],
        nl
      );
  }
}

function scanMaxHandleInRaw(rawStrings: readonly string[]): number {
  let maxHandle = 0x100;
  for (const raw of rawStrings) {
    const lines = raw.split(/\r\n|\n|\r/);
    for (let i = 0; i + 1 < lines.length; i += 2) {
      if (lines[i].trim() === '5') {
        const parsed = parseInt(lines[i + 1].trim(), 16);
        if (Number.isFinite(parsed) && parsed > maxHandle) {
          maxHandle = parsed;
        }
      }
    }
  }
  return maxHandle;
}

/**
 * Serializes all 16 `AnyCadEntity` kinds, `LAYER` & mechanical `LTYPE` tables,
 * `BLOCKS`, and any opaque passthrough records/sections (`preservedRawEntities` /
 * `preservedSections`) into a valid `AC1027` (or compatible) DXF string ending in `0\nEOF\n`.
 */
export function writeForgivingDxf(
  entities:
    | ReadonlyMap<string, CADEntity | AnyCadEntity>
    | readonly (CADEntity | AnyCadEntity)[],
  layerDoc: LayerDocument,
  auxDoc: CadAuxDocument,
  baseMeta?: ForgivingDxfMeta | ForgivingDxfExtendedMeta | null
): string {
  const nl = '\n';
  const entityList: AnyCadEntity[] =
    entities instanceof Map ||
    typeof (entities as ReadonlyMap<string, AnyCadEntity>).values === 'function'
      ? Array.from((entities as ReadonlyMap<string, AnyCadEntity>).values())
      : Array.from(entities as readonly AnyCadEntity[]);

  const meta = (baseMeta ?? auxDoc.dxfMeta) as ForgivingDxfExtendedMeta | null | undefined;
  const rawPreservedEntities = (meta?.preservedRawEntities ?? []).filter(
    (entry): entry is string => typeof entry === 'string' && entry.trim().length > 0
  );
  const preservedSections = meta?.preservedSections ?? {};

  const targetVersion =
    meta?.version && /^AC10(15|18|21|24|27|32)$/i.test(meta.version)
      ? meta.version.toUpperCase()
      : 'AC1027';

  let nextHandle = Math.max(
    0x100,
    scanMaxHandleInRaw([...rawPreservedEntities, ...Object.values(preservedSections)]) + 1
  );
  const allocateHandle = (): string => (nextHandle++).toString(16).toUpperCase();

  // Build complete layer map (ensuring layer '0' and every entity/block layer exists).
  const exportLayers = new Map<string, CadLayer>();
  for (const layer of layerDoc.layers.values()) {
    exportLayers.set(layer.name.toLowerCase(), layer);
  }
  const ensureExportLayer = (layerId: string) => {
    const resolvedName = resolveLayerNameForExport(layerId, layerDoc);
    const key = resolvedName.toLowerCase();
    if (!exportLayers.has(key)) {
      exportLayers.set(key, {
        id: resolvedName,
        name: resolvedName,
        color: '#ffffff',
        lineType: 'Continuous',
        lineWeight: '0.25',
        on: true,
        frozen: false,
        locked: false,
        external: false,
        reserved: ['0', 'defpoints'].includes(key),
      });
    }
  };
  ensureExportLayer('0');
  for (const e of entityList) ensureExportLayer(e.layer);
  for (const block of auxDoc.blocks.values()) {
    for (const child of block.entities) ensureExportLayer(child.layer);
  }

  // Collect all linetypes (always include the 5 standard mechanical linetypes + any custom names).
  const customLineTypes = new Set<string>();
  const addCustomLt = (lt: string | undefined) => {
    if (!lt) return;
    const upper = lt.trim().toUpperCase();
    if (!upper || upper === 'BYLAYER' || upper === 'BYBLOCK') return;
    if (!matchMechanicalKey(upper)) customLineTypes.add(upper);
  };
  for (const l of exportLayers.values()) addCustomLt(l.lineType);
  for (const e of entityList) addCustomLt((e as StyledEntity).lineType);

  // Build TABLES section
  const allLtypeCount = MECHANICAL_LINETYPES.length + customLineTypes.size;
  let tablesContent = formatTags([0, 'TABLE', 2, 'LTYPE', 70, allLtypeCount], nl);
  for (const ltName of MECHANICAL_LINETYPES) {
    const def = MECHANICAL_LINETYPE_DEFS[ltName];
    const ltTags: (string | number)[] = [
      0,
      'LTYPE',
      5,
      allocateHandle(),
      100,
      'AcDbSymbolTableRecord',
      100,
      'AcDbLinetypeTableRecord',
      2,
      def.name,
      70,
      0,
      3,
      def.description,
      72,
      65,
      73,
      def.dxfSegments.length,
      40,
      def.dxfPatternLength,
    ];
    for (const seg of def.dxfSegments) {
      ltTags.push(49, seg, 74, 0);
    }
    tablesContent += formatTags(ltTags, nl);
  }
  for (const customName of customLineTypes) {
    tablesContent += formatTags(
      [
        0,
        'LTYPE',
        5,
        allocateHandle(),
        100,
        'AcDbSymbolTableRecord',
        100,
        'AcDbLinetypeTableRecord',
        2,
        customName,
        70,
        0,
        3,
        customName,
        72,
        65,
        73,
        0,
        40,
        0,
      ],
      nl
    );
  }
  tablesContent += formatTags([0, 'ENDTAB'], nl);

  const exportLayerList = Array.from(exportLayers.values());
  tablesContent += formatTags([0, 'TABLE', 2, 'LAYER', 70, exportLayerList.length], nl);
  for (const layer of exportLayerList) {
    const flags = (layer.frozen ? 1 : 0) | (layer.locked ? 4 : 0);
    const colorTags = buildColorGroupTags(layer.color, false, layer.on);
    tablesContent += formatTags(
      [
        0,
        'LAYER',
        5,
        allocateHandle(),
        100,
        'AcDbSymbolTableRecord',
        100,
        'AcDbLayerTableRecord',
        2,
        layer.name,
        70,
        flags,
        ...colorTags,
        6,
        layer.lineType.toUpperCase(),
        370,
        writeLineWeight(layer.lineWeight, false),
      ],
      nl
    );
  }
  tablesContent += formatTags([0, 'ENDTAB'], nl);

  // Build BLOCKS section
  let blocksContent = '';
  for (const block of auxDoc.blocks.values()) {
    blocksContent += formatTags(
      [
        0,
        'BLOCK',
        5,
        allocateHandle(),
        100,
        'AcDbEntity',
        8,
        '0',
        100,
        'AcDbBlockBegin',
        2,
        block.name,
        70,
        0,
        10,
        block.basePoint.x,
        20,
        block.basePoint.y,
        30,
        0,
        3,
        block.name,
      ],
      nl
    );
    for (const child of block.entities) {
      blocksContent += serializeEntityForDxf(child, allocateHandle, layerDoc, nl);
    }
    blocksContent += formatTags(
      [0, 'ENDBLK', 5, allocateHandle(), 100, 'AcDbEntity', 8, '0', 100, 'AcDbBlockEnd'],
      nl
    );
  }

  // Build ENTITIES section (all editable entities + verbatim passthrough records)
  let entitiesContent = '';
  for (const entity of entityList) {
    entitiesContent += serializeEntityForDxf(entity, allocateHandle, layerDoc, nl);
  }
  for (const rawRecord of rawPreservedEntities) {
    const normalizedRaw = rawRecord.replace(/\r\n/g, nl).replace(/\r/g, nl);
    entitiesContent += normalizedRaw.endsWith(nl) ? normalizedRaw : normalizedRaw + nl;
  }

  // Build HEADER section (computed last so $HANDSEED > every allocated handle)
  const insunitsCode =
    auxDoc.units.unit === 'mm' ? 4 : auxDoc.units.unit === 'inch' ? 1 : 0;
  const currentLayerName = resolveLayerNameForExport(layerDoc.current, layerDoc);
  const headerContent = formatTags(
    [
      0,
      'SECTION',
      2,
      'HEADER',
      9,
      '$ACADVER',
      1,
      targetVersion,
      9,
      '$INSUNITS',
      70,
      insunitsCode,
      9,
      '$CLAYER',
      8,
      currentLayerName,
      9,
      '$PLINEGEN',
      70,
      1,
      9,
      '$MIRRTEXT',
      70,
      auxDoc.units.mirrtext,
      9,
      '$HANDSEED',
      5,
      (nextHandle + 1).toString(16).toUpperCase(),
      0,
      'ENDSEC',
    ],
    nl
  );

  let extraBeforeTables = '';
  let extraAfterEntities = '';
  for (const [secName, rawSection] of Object.entries(preservedSections)) {
    const normalizedSec = rawSection.replace(/\r\n/g, nl).replace(/\r/g, nl);
    const withTrailing = normalizedSec.endsWith(nl) ? normalizedSec : normalizedSec + nl;
    if (secName.toUpperCase() === 'CLASSES') {
      extraBeforeTables += withTrailing;
    } else {
      extraAfterEntities += withTrailing;
    }
  }

  return (
    headerContent +
    extraBeforeTables +
    formatTags([0, 'SECTION', 2, 'TABLES'], nl) +
    tablesContent +
    formatTags([0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS'], nl) +
    blocksContent +
    formatTags([0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES'], nl) +
    entitiesContent +
    formatTags([0, 'ENDSEC'], nl) +
    extraAfterEntities +
    formatTags([0, 'EOF'], nl)
  );
}
