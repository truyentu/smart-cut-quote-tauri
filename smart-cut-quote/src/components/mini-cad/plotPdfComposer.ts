/**
 * Strictly Read-Only Vector Plot Sheet Composer & jsPDF Exporter
 * Contract #27: F-PLOT-EXPORTPDF (CAD-ANNOTATE-BLOCKS-PLOT-B01)
 *
 * Clean-room TypeScript implementation:
 * - Paper sizes: A4 (297×210 mm), A3 (420×297 mm) in Landscape or Portrait.
 * - Plot areas: Extents (finite visible geometry) or Window ([windowMin, windowMax]).
 * - Scales: Fit to Paper or exact metric ratios 1:1, 1:2, 2:1.
 * - Styles: Monochrome (#000000 crisp technical lines) vs Layer Colors.
 * - Expands INSERT blocks (Layer 0 / ByBlock inheritance), bulged polylines,
 *   analytic ellipses, cubic splines, island-excluded hatches, dimensions, mleaders,
 *   texts/mtexts, and viewport-clipped construction guides.
 * - Strictly read-only: never mutates entities, layerDoc, auxDoc, dirty, or Undo/Redo stacks.
 */

import { jsPDF } from 'jspdf';
import type { BoundingBox, Point2D } from '../../lib/dxf-editor/types';
import { GEOM_EPS, sampleBulgedPolyline } from './bulgeGeometry';
import { expandInsertPrimitives, computeEntityBoundingBox } from './blockEngine';
import type {
  AnyCadEntity,
  CadAuxDocument,
  DimensionCadEntity,
  HatchCadEntity,
  MLeaderCadEntity,
  MTextCadEntity,
  TextCadEntity,
} from './cadEntities';
import { arcSweep } from './curveGeometry';
import { isFullEllipse, sampleEllipsePoints, sampleSplinePoints } from './ellipseSplineGeometry';
import { resolveStyle, type LayerDocument, type StyledEntity } from './layerDocument';
import { clipInfiniteGuideToViewport } from './xlineRayGeometry';

export const PLOT_EPS = GEOM_EPS; // 1e-7 mm
export const PLOT_DEFAULT_MARGIN_MM = 10;
const TITLE_STRIP_HEIGHT_MM = 14;
const MAX_HATCH_SCANLINES = 240;

export type PlotPaperSize = 'A4' | 'A3';
export type PlotOrientation = 'landscape' | 'portrait';
export type PlotAreaMode = 'extents' | 'window';
export type PlotScaleOption = 'fit' | '1:1' | '1:2' | '2:1';
export type PlotColorStyle = 'monochrome' | 'layerColors';

export interface PlotSheetOptions {
  paper: PlotPaperSize;
  orientation: PlotOrientation;
  area: PlotAreaMode;
  windowMin?: Point2D;
  windowMax?: Point2D;
  scale: PlotScaleOption;
  style: PlotColorStyle;
  title?: string;
  marginMm?: number;
  includeBorder?: boolean;
  includeTitleBlock?: boolean;
}

export interface PlotPolylinePrimitive {
  points: Point2D[];
  closed: boolean;
  strokeColor: string;
  lineWidthMm: number;
  dashed?: boolean;
  sourceEntityId?: string;
  isChrome?: boolean;
}

export interface PlotPolygonPrimitive {
  /** Outer contour followed by any interior island cutout loops (even-odd fill rule). */
  loops: Point2D[][];
  fillColor: string;
  fillOpacity: number;
  strokeColor?: string;
  lineWidthMm?: number;
  sourceEntityId?: string;
}

export interface PlotTextPrimitive {
  x: number;
  y: number;
  text: string;
  fontSizeMm: number;
  rotationDeg: number;
  color: string;
  align: 'left' | 'center' | 'right';
  sourceEntityId?: string;
  isChrome?: boolean;
}

export interface PlotSheetModel {
  paper: PlotPaperSize;
  orientation: PlotOrientation;
  paperWidthMm: number;
  paperHeightMm: number;
  marginMm: number;
  printableBox: BoundingBox;
  worldBounds: BoundingBox;
  scaleOption: PlotScaleOption;
  effectiveScale: number;
  style: PlotColorStyle;
  title: string;
  unitLabel: string;
  entityCount: number;
  polylines: PlotPolylinePrimitive[];
  polygons: PlotPolygonPrimitive[];
  texts: PlotTextPrimitive[];
}

// ============================================================================
// Paper Size, Style & Clipping Helpers
// ============================================================================

const PAPER_LONG_SHORT_MM: Record<PlotPaperSize, [number, number]> = {
  A4: [297, 210],
  A3: [420, 297],
};

export function getPaperDimensionsMm(
  paper: PlotPaperSize,
  orientation: PlotOrientation
): { widthMm: number; heightMm: number } {
  const [longSide, shortSide] = PAPER_LONG_SHORT_MM[paper];
  return orientation === 'landscape'
    ? { widthMm: longSide, heightMm: shortSide }
    : { widthMm: shortSide, heightMm: longSide };
}

function resolvePlotColor(
  rawColor: string | null | undefined,
  style: PlotColorStyle
): string {
  if (style === 'monochrome') {
    return '#000000';
  }
  const trimmed = (rawColor ?? '').trim();
  if (!trimmed) return '#111827';
  const lower = trimmed.toLowerCase();
  // Pure white lines from dark canvas theme would vanish on white paper.
  if (lower === '#ffffff' || lower === '#fff' || lower === 'white') {
    return '#111827';
  }
  return trimmed;
}

function resolveLineWidthMm(rawWeight: string | null | undefined): number {
  const parsed = Number(rawWeight);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0.25;
  }
  return Math.max(0.12, Math.min(1.5, parsed));
}

function pointInBox(p: Point2D, box: BoundingBox, tol = 1e-6): boolean {
  return (
    p.x >= box.minX - tol &&
    p.x <= box.maxX + tol &&
    p.y >= box.minY - tol &&
    p.y <= box.maxY + tol
  );
}

/**
 * Liang-Barsky 2D segment clipping against an axis-aligned rectangle.
 */
function clipSegmentToBox(
  p1: Point2D,
  p2: Point2D,
  box: BoundingBox
): [Point2D, Point2D] | null {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  let t0 = 0;
  let t1 = 1;

  const edges: Array<[number, number]> = [
    [-dx, p1.x - box.minX],
    [dx, box.maxX - p1.x],
    [-dy, p1.y - box.minY],
    [dy, box.maxY - p1.y],
  ];

  for (const [p, q] of edges) {
    if (Math.abs(p) <= 1e-12) {
      if (q < -1e-9) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }

  if (t1 < t0) return null;
  return [
    { x: p1.x + t0 * dx, y: p1.y + t0 * dy },
    { x: p1.x + t1 * dx, y: p1.y + t1 * dy },
  ];
}

function clipPolylineToBox(
  points: readonly Point2D[],
  closed: boolean,
  box: BoundingBox
): Array<{ points: Point2D[]; closed: boolean }> {
  if (points.length < 2) return [];

  if (points.every((p) => pointInBox(p, box))) {
    return [{ points: points.map((p) => ({ x: p.x, y: p.y })), closed }];
  }

  const out: Array<{ points: Point2D[]; closed: boolean }> = [];
  const segCount = closed ? points.length : points.length - 1;
  let currentRun: Point2D[] = [];

  for (let i = 0; i < segCount; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const clipped = clipSegmentToBox(a, b, box);
    if (!clipped) {
      if (currentRun.length >= 2) {
        out.push({ points: currentRun, closed: false });
      }
      currentRun = [];
      continue;
    }
    const [c0, c1] = clipped;
    if (currentRun.length === 0) {
      currentRun = [c0, c1];
    } else {
      const last = currentRun[currentRun.length - 1];
      if (Math.hypot(last.x - c0.x, last.y - c0.y) <= 1e-5) {
        currentRun.push(c1);
      } else {
        if (currentRun.length >= 2) {
          out.push({ points: currentRun, closed: false });
        }
        currentRun = [c0, c1];
      }
    }
  }

  if (currentRun.length >= 2) {
    out.push({ points: currentRun, closed: false });
  }
  return out;
}

// ============================================================================
// Geometry Sampling & Annotation Stroke Builders (World Space)
// ============================================================================

function sampleCircleWorld(center: Point2D, radius: number, segments = 72): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i < segments; i++) {
    const theta = (2 * Math.PI * i) / segments;
    pts.push({
      x: center.x + radius * Math.cos(theta),
      y: center.y + radius * Math.sin(theta),
    });
  }
  return pts;
}

function sampleArcWorld(
  center: Point2D,
  radius: number,
  startAngle: number,
  sweep: number
): Point2D[] {
  const steps = Math.max(12, Math.ceil((Math.abs(sweep) / (2 * Math.PI)) * 72));
  const pts: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = startAngle + (sweep * i) / steps;
    pts.push({
      x: center.x + radius * Math.cos(angle),
      y: center.y + radius * Math.sin(angle),
    });
  }
  return pts;
}

/**
 * Even-odd scanline clipping for non-solid hatches (ANSI31, ANSI32, etc.).
 * Automatically excludes enclosed interior hole/slot islands!
 */
function buildHatchPatternSegmentsWorld(hatch: HatchCadEntity): Array<[Point2D, Point2D]> {
  const loopsWorld: Point2D[][] = [];
  for (const loop of hatch.loops) {
    const sampled = sampleBulgedPolyline(loop.vertices, true, 24);
    if (sampled.length >= 3) {
      loopsWorld.push(sampled);
    }
  }
  if (loopsWorld.length === 0) return [];

  const patternUpper = hatch.pattern.trim().toUpperCase();
  const baseAngle = patternUpper.startsWith('ANSI') ? Math.PI / 4 : 0;
  const theta = baseAngle + (Number.isFinite(hatch.angle) ? hatch.angle : 0);
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);

  // Local frame: u along hatch lines (cos, sin), v perpendicular (-sin, cos).
  const toLocal = (p: Point2D) => ({
    u: p.x * cos + p.y * sin,
    v: -p.x * sin + p.y * cos,
  });
  const toWorld = (u: number, v: number): Point2D => ({
    x: u * cos - v * sin,
    y: u * sin + v * cos,
  });

  const localLoops = loopsWorld.map((ring) => ring.map(toLocal));
  let vMin = Infinity;
  let vMax = -Infinity;
  for (const ring of localLoops) {
    for (const pt of ring) {
      if (pt.v < vMin) vMin = pt.v;
      if (pt.v > vMax) vMax = pt.v;
    }
  }
  if (!Number.isFinite(vMin) || vMax - vMin <= PLOT_EPS) return [];

  const scale = Number.isFinite(hatch.scale) && hatch.scale > 0.05 ? hatch.scale : 1;
  const rawSpacing = 3.175 * scale;
  const minSpacing = (vMax - vMin) / MAX_HATCH_SCANLINES;
  const spacing = Math.max(rawSpacing, minSpacing, 0.25);

  const offsets = patternUpper === 'ANSI32' ? [0, spacing * 0.25] : [0];
  const segments: Array<[Point2D, Point2D]> = [];

  const startV = Math.floor(vMin / spacing) * spacing + spacing * 0.5;
  for (let baseV = startV; baseV <= vMax; baseV += spacing) {
    for (const deltaV of offsets) {
      const v = baseV + deltaV;
      if (v <= vMin + PLOT_EPS || v >= vMax - PLOT_EPS) continue;

      const uHits: number[] = [];
      for (const ring of localLoops) {
        const m = ring.length;
        for (let i = 0; i < m; i++) {
          const a = ring[i];
          const b = ring[(i + 1) % m];
          if ((a.v <= v && b.v > v) || (b.v <= v && a.v > v)) {
            const t = (v - a.v) / (b.v - a.v);
            uHits.push(a.u + t * (b.u - a.u));
          }
        }
      }

      if (uHits.length < 2) continue;
      uHits.sort((a, b) => a - b);
      for (let i = 0; i + 1 < uHits.length; i += 2) {
        const u1 = uHits[i];
        const u2 = uHits[i + 1];
        if (u2 - u1 > PLOT_EPS) {
          segments.push([toWorld(u1, v), toWorld(u2, v)]);
        }
      }
    }
  }

  return segments;
}

function buildArrowHeadWorld(tip: Point2D, from: Point2D, size: number): Array<[Point2D, Point2D]> {
  const dx = tip.x - from.x;
  const dy = tip.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len <= PLOT_EPS || size <= PLOT_EPS) return [];
  const ux = dx / len;
  const uy = dy / len;
  const wingLen = size;
  const wingHalfW = size * 0.32;
  const baseX = tip.x - ux * wingLen;
  const baseY = tip.y - uy * wingLen;
  const left: Point2D = { x: baseX - uy * wingHalfW, y: baseY + ux * wingHalfW };
  const right: Point2D = { x: baseX + uy * wingHalfW, y: baseY - ux * wingHalfW };
  return [
    [tip, left],
    [tip, right],
  ];
}

function buildDimensionPrimitivesWorld(
  dim: DimensionCadEntity,
  precision: number
): { strokes: Point2D[][]; label: string; labelPos: Point2D; labelAngleDeg: number } {
  const strokes: Point2D[][] = [];
  const p1 = dim.defPoint1;
  const p2 = dim.defPoint2 ?? dim.textPosition;
  const textPos = dim.textPosition;
  const fmt = (val: number) => val.toFixed(precision);

  let label = dim.textOverride?.trim() ?? '';
  let labelAngleDeg = 0;

  if (dim.kind === 'linear') {
    const dx = Math.abs(p2.x - p1.x);
    const dy = Math.abs(p2.y - p1.y);
    const rotRad = dim.rotation ?? 0;
    const isVertical =
      dim.rotation !== undefined
        ? Math.abs(Math.sin(rotRad)) > Math.abs(Math.cos(rotRad))
        : Math.abs(textPos.x - (p1.x + p2.x) * 0.5) > Math.abs(textPos.y - (p1.y + p2.y) * 0.5);

    if (isVertical) {
      const dimX = textPos.x;
      const d1: Point2D = { x: dimX, y: p1.y };
      const d2: Point2D = { x: dimX, y: p2.y };
      strokes.push([p1, d1], [p2, d2], [d1, d2]);
      const arrow = Math.max(1.2, Math.min(3.0, dy * 0.12));
      for (const seg of [...buildArrowHeadWorld(d1, d2, arrow), ...buildArrowHeadWorld(d2, d1, arrow)]) {
        strokes.push(seg);
      }
      if (!label) label = fmt(dim.measurement ?? dy);
      labelAngleDeg = 90;
    } else {
      const dimY = textPos.y;
      const d1: Point2D = { x: p1.x, y: dimY };
      const d2: Point2D = { x: p2.x, y: dimY };
      strokes.push([p1, d1], [p2, d2], [d1, d2]);
      const arrow = Math.max(1.2, Math.min(3.0, dx * 0.12));
      for (const seg of [...buildArrowHeadWorld(d1, d2, arrow), ...buildArrowHeadWorld(d2, d1, arrow)]) {
        strokes.push(seg);
      }
      if (!label) label = fmt(dim.measurement ?? dx);
      labelAngleDeg = 0;
    }
  } else if (dim.kind === 'aligned') {
    const vx = p2.x - p1.x;
    const vy = p2.y - p1.y;
    const len = Math.hypot(vx, vy);
    if (len > PLOT_EPS) {
      const ux = vx / len;
      const uy = vy / len;
      const nx = -uy;
      const ny = ux;
      const offset = (textPos.x - p1.x) * nx + (textPos.y - p1.y) * ny;
      const d1: Point2D = { x: p1.x + nx * offset, y: p1.y + ny * offset };
      const d2: Point2D = { x: p2.x + nx * offset, y: p2.y + ny * offset };
      strokes.push([p1, d1], [p2, d2], [d1, d2]);
      const arrow = Math.max(1.2, Math.min(3.0, len * 0.12));
      for (const seg of [...buildArrowHeadWorld(d1, d2, arrow), ...buildArrowHeadWorld(d2, d1, arrow)]) {
        strokes.push(seg);
      }
      labelAngleDeg = (Math.atan2(uy, ux) * 180) / Math.PI;
    }
    if (!label) label = fmt(dim.measurement ?? len);
  } else if (dim.kind === 'radius' || dim.kind === 'diameter') {
    const r = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (dim.kind === 'diameter' && r > PLOT_EPS) {
      const opposite: Point2D = { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y };
      strokes.push([opposite, p2], [p2, textPos]);
      const arrow = Math.max(1.2, Math.min(3.0, r * 0.2));
      for (const seg of [
        ...buildArrowHeadWorld(p2, p1, arrow),
        ...buildArrowHeadWorld(opposite, p1, arrow),
      ]) {
        strokes.push(seg);
      }
      if (!label) label = `Ø${fmt(dim.measurement ?? 2 * r)}`;
    } else {
      strokes.push([p1, p2], [p2, textPos]);
      const arrow = Math.max(1.2, Math.min(3.0, r * 0.2));
      for (const seg of buildArrowHeadWorld(p2, p1, arrow)) {
        strokes.push(seg);
      }
      if (!label) label = `R${fmt(dim.measurement ?? r)}`;
    }
  } else if (dim.kind === 'angular') {
    const p3 = dim.defPoint3 ?? textPos;
    strokes.push([p1, p2], [p1, p3]);
    const a1 = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    const a2 = Math.atan2(p3.y - p1.y, p3.x - p1.x);
    let sweep = ((a2 - a1) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    if (sweep > Math.PI) sweep = 2 * Math.PI - sweep;
    const arcR = Math.max(PLOT_EPS, Math.hypot(textPos.x - p1.x, textPos.y - p1.y));
    const startA = ((a2 - a1 + 2 * Math.PI) % (2 * Math.PI)) <= Math.PI ? a1 : a2;
    strokes.push(sampleArcWorld(p1, arcR, startA, sweep));
    if (!label) {
      const deg = dim.measurement ?? (sweep * 180) / Math.PI;
      label = `${deg.toFixed(Math.min(precision, 2))}°`;
    }
  } else {
    // Ordinate datum dimension
    const elbow: Point2D =
      Math.abs(textPos.x - p1.x) >= Math.abs(textPos.y - p1.y)
        ? { x: textPos.x, y: p1.y }
        : { x: p1.x, y: textPos.y };
    strokes.push([p1, elbow, textPos]);
    if (!label) {
      const isXDatum = Math.abs(textPos.y - p1.y) >= Math.abs(textPos.x - p1.x);
      label = isXDatum
        ? `X=${fmt(dim.measurement ?? p1.x)}`
        : `Y=${fmt(dim.measurement ?? p1.y)}`;
    }
  }

  return { strokes, label, labelPos: textPos, labelAngleDeg };
}

function buildMLeaderPrimitivesWorld(mleader: MLeaderCadEntity): Point2D[][] {
  const strokes: Point2D[][] = [];
  if (mleader.vertices.length >= 2) {
    strokes.push(mleader.vertices.map((p) => ({ x: p.x, y: p.y })));
    const arrow = mleader.arrowSize ?? Math.max(1.5, mleader.height * 0.7);
    for (const seg of buildArrowHeadWorld(mleader.vertices[0], mleader.vertices[1], arrow)) {
      strokes.push(seg);
    }
  }
  return strokes;
}

// ============================================================================
// Core Composer: composePlotSheet (Strictly Read-Only)
// ============================================================================

interface RenderableItem {
  entity: AnyCadEntity;
  color: string;
  lineWidthMm: number;
  dashed: boolean;
}

function collectVisiblePrimitives(
  entities: readonly AnyCadEntity[],
  layerDoc: LayerDocument,
  auxDoc: CadAuxDocument,
  plotStyle: PlotColorStyle
): RenderableItem[] {
  const items: RenderableItem[] = [];

  const pushIfVisible = (entity: AnyCadEntity) => {
    const resolved = resolveStyle(entity as unknown as StyledEntity, layerDoc);
    if (!resolved.visible) return;

    if (entity.type === 'INSERT') {
      const expanded = expandInsertPrimitives(entity, auxDoc.blocks);
      for (const primitive of expanded) {
        pushIfVisible(primitive);
      }
      return;
    }

    items.push({
      entity,
      color: resolvePlotColor(resolved.color, plotStyle),
      lineWidthMm: resolveLineWidthMm(resolved.lineWeight),
      dashed: resolved.lineType === 'Dashed',
    });
  };

  for (const entity of entities) {
    pushIfVisible(entity);
  }

  return items;
}

function resolvePlotScaleRatio(scaleOption: PlotScaleOption): number | null {
  switch (scaleOption) {
    case '1:1':
      return 1;
    case '1:2':
      return 0.5;
    case '2:1':
      return 2;
    case 'fit':
      return null;
  }
}

/**
 * Compose a strictly read-only vector `PlotSheetModel` in physical sheet millimeters
 * `[0..paperWidthMm, 0..paperHeightMm]` suitable for both live SVG preview and jsPDF export.
 */
export function composePlotSheet(
  entities: readonly AnyCadEntity[],
  layerDoc: LayerDocument,
  auxDoc: CadAuxDocument,
  options: PlotSheetOptions
): PlotSheetModel {
  const { widthMm: paperWidthMm, heightMm: paperHeightMm } = getPaperDimensionsMm(
    options.paper,
    options.orientation
  );

  const marginMm = Math.max(
    0,
    Math.min(
      options.marginMm ?? PLOT_DEFAULT_MARGIN_MM,
      Math.min(paperWidthMm, paperHeightMm) * 0.25
    )
  );
  const includeBorder = options.includeBorder ?? true;
  const includeTitleBlock = options.includeTitleBlock ?? true;

  const frameBox: BoundingBox = {
    minX: marginMm,
    minY: marginMm,
    maxX: paperWidthMm - marginMm,
    maxY: paperHeightMm - marginMm,
  };

  const printableBox: BoundingBox = {
    minX: frameBox.minX,
    minY: frameBox.minY,
    maxX: frameBox.maxX,
    maxY: includeTitleBlock ? frameBox.maxY - TITLE_STRIP_HEIGHT_MM : frameBox.maxY,
  };

  const printableW = Math.max(1, printableBox.maxX - printableBox.minX);
  const printableH = Math.max(1, printableBox.maxY - printableBox.minY);

  const visibleItems = collectVisiblePrimitives(entities, layerDoc, auxDoc, options.style);

  // Determine world-space plot area bounds.
  let worldBounds: BoundingBox;
  if (options.area === 'window') {
    const wMin = options.windowMin;
    const wMax = options.windowMax;
    if (
      !wMin ||
      !wMax ||
      !Number.isFinite(wMin.x) ||
      !Number.isFinite(wMin.y) ||
      !Number.isFinite(wMax.x) ||
      !Number.isFinite(wMax.y)
    ) {
      throw new Error('Vùng Plot Window cần tọa độ Min/Max hữu hạn.');
    }
    const minX = Math.min(wMin.x, wMax.x);
    const maxX = Math.max(wMin.x, wMax.x);
    const minY = Math.min(wMin.y, wMax.y);
    const maxY = Math.max(wMin.y, wMax.y);
    if (maxX - minX <= PLOT_EPS || maxY - minY <= PLOT_EPS) {
      throw new Error('Vùng Plot Window phải có chiều rộng và chiều cao lớn hơn 0.');
    }
    worldBounds = { minX, minY, maxX, maxY };
  } else {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const item of visibleItems) {
      const box = computeEntityBoundingBox(item.entity, auxDoc.blocks);
      if (!box) continue;
      if (box.minX < minX) minX = box.minX;
      if (box.minY < minY) minY = box.minY;
      if (box.maxX > maxX) maxX = box.maxX;
      if (box.maxY > maxY) maxY = box.maxY;
    }

    if (!Number.isFinite(minX)) {
      worldBounds = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    } else {
      // Ensure non-zero extents for collinear/horizontal/vertical single-line drawings.
      if (maxX - minX <= PLOT_EPS) {
        minX -= 5;
        maxX += 5;
      }
      if (maxY - minY <= PLOT_EPS) {
        minY -= 5;
        maxY += 5;
      }
      worldBounds = { minX, minY, maxX, maxY };
    }
  }

  const worldW = Math.max(PLOT_EPS, worldBounds.maxX - worldBounds.minX);
  const worldH = Math.max(PLOT_EPS, worldBounds.maxY - worldBounds.minY);
  const worldCx = (worldBounds.minX + worldBounds.maxX) * 0.5;
  const worldCy = (worldBounds.minY + worldBounds.maxY) * 0.5;

  const explicitRatio = resolvePlotScaleRatio(options.scale);
  const fitPaddingMm = 6;
  const effectiveScale =
    explicitRatio ??
    Math.min(
      Math.max(1, printableW - 2 * fitPaddingMm) / worldW,
      Math.max(1, printableH - 2 * fitPaddingMm) / worldH
    );

  const sheetCx = (printableBox.minX + printableBox.maxX) * 0.5;
  const sheetCy = (printableBox.minY + printableBox.maxY) * 0.5;

  // Map CAD world (Y-up) -> Sheet paper mm (Y-down).
  const worldToSheet = (p: Point2D): Point2D => ({
    x: sheetCx + (p.x - worldCx) * effectiveScale,
    y: sheetCy - (p.y - worldCy) * effectiveScale,
  });

  // World-space bounding box corresponding to printableBox for clipping infinite guides.
  const halfWorldClipW = printableW / (2 * effectiveScale);
  const halfWorldClipH = printableH / (2 * effectiveScale);
  const worldClipBox: BoundingBox = {
    minX: worldCx - halfWorldClipW,
    maxX: worldCx + halfWorldClipW,
    minY: worldCy - halfWorldClipH,
    maxY: worldCy + halfWorldClipH,
  };

  const polylines: PlotPolylinePrimitive[] = [];
  const polygons: PlotPolygonPrimitive[] = [];
  const texts: PlotTextPrimitive[] = [];

  const pushWorldPolyline = (
    worldPts: readonly Point2D[],
    closed: boolean,
    item: RenderableItem,
    dashedOverride?: boolean
  ) => {
    const sheetPts = worldPts.map(worldToSheet);
    const pieces = clipPolylineToBox(sheetPts, closed, printableBox);
    for (const piece of pieces) {
      polylines.push({
        points: piece.points,
        closed: piece.closed,
        strokeColor: item.color,
        lineWidthMm: item.lineWidthMm,
        dashed: dashedOverride ?? item.dashed,
        sourceEntityId: item.entity.id,
      });
    }
  };

  const pushTextLines = (
    entity: TextCadEntity | MTextCadEntity,
    item: RenderableItem
  ) => {
    const lines = entity.text.split(/\r?\n/);
    const fontSizeMm = Math.max(1.0, entity.height * effectiveScale);
    const rotationDeg = (entity.rotation * 180) / Math.PI;
    const align: 'left' | 'center' | 'right' =
      entity.type === 'TEXT'
        ? entity.hAlign ?? 'left'
        : entity.attachment && [2, 5, 8].includes(entity.attachment)
          ? 'center'
          : entity.attachment && [3, 6, 9].includes(entity.attachment)
            ? 'right'
            : 'left';

    const lineStepWorld = entity.height * (entity.type === 'MTEXT' ? entity.lineSpacing ?? 1.35 : 1.35);
    const sinR = Math.sin(entity.rotation);
    const cosR = Math.cos(entity.rotation);

    for (let i = 0; i < lines.length; i++) {
      const textLine = lines[i];
      if (!textLine) continue;
      // Subsequent MTEXT lines step downward in world space along (sinR, -cosR).
      const worldPos: Point2D = {
        x: entity.position.x + i * lineStepWorld * sinR,
        y: entity.position.y - i * lineStepWorld * cosR,
      };
      const sp = worldToSheet(worldPos);
      if (!pointInBox(sp, printableBox, fontSizeMm)) continue;
      texts.push({
        x: sp.x,
        y: sp.y,
        text: textLine,
        fontSizeMm,
        rotationDeg,
        color: item.color,
        align,
        sourceEntityId: entity.id,
      });
    }
  };

  const precision = auxDoc.units.precision;

  for (const item of visibleItems) {
    const e = item.entity;
    switch (e.type) {
      case 'LINE': {
        pushWorldPolyline([e.start, e.end], false, item);
        break;
      }

      case 'CIRCLE': {
        pushWorldPolyline(sampleCircleWorld(e.center, e.radius, 72), true, item);
        break;
      }

      case 'ARC': {
        const sweep = arcSweep(e);
        pushWorldPolyline(sampleArcWorld(e.center, e.radius, e.startAngle, sweep), false, item);
        break;
      }

      case 'POLYLINE': {
        const pts = sampleBulgedPolyline(e.vertices, e.closed, 32);
        pushWorldPolyline(pts, e.closed, item);
        break;
      }

      case 'ELLIPSE': {
        const full = isFullEllipse(e);
        const pts = sampleEllipsePoints(e, 72);
        pushWorldPolyline(full && pts.length > 1 ? pts.slice(0, -1) : pts, full, item);
        break;
      }

      case 'SPLINE': {
        const pts = sampleSplinePoints(e, 24);
        pushWorldPolyline(e.closed && pts.length > 1 ? pts.slice(0, -1) : pts, e.closed, item);
        break;
      }

      case 'XLINE':
      case 'RAY': {
        const clipped = clipInfiniteGuideToViewport(e, worldClipBox);
        if (clipped) {
          pushWorldPolyline(clipped, false, item, true);
        }
        break;
      }

      case 'TEXT':
      case 'MTEXT': {
        pushTextLines(e, item);
        break;
      }

      case 'DIMENSION': {
        const geom = buildDimensionPrimitivesWorld(e, precision);
        for (const stroke of geom.strokes) {
          pushWorldPolyline(stroke, false, item);
        }
        if (geom.label) {
          const sp = worldToSheet(geom.labelPos);
          if (pointInBox(sp, printableBox, 5)) {
            texts.push({
              x: sp.x,
              y: sp.y,
              text: geom.label,
              fontSizeMm: Math.max(2.2, Math.min(4.0, 2.8)),
              rotationDeg: geom.labelAngleDeg,
              color: item.color,
              align: 'center',
              sourceEntityId: e.id,
            });
          }
        }
        break;
      }

      case 'MLEADER': {
        const strokes = buildMLeaderPrimitivesWorld(e);
        for (const stroke of strokes) {
          pushWorldPolyline(stroke, false, item);
        }
        const sp = worldToSheet(e.textPosition);
        if (e.text.trim() && pointInBox(sp, printableBox, 6)) {
          texts.push({
            x: sp.x,
            y: sp.y,
            text: e.text,
            fontSizeMm: Math.max(1.8, e.height * effectiveScale),
            rotationDeg: 0,
            color: item.color,
            align: 'left',
            sourceEntityId: e.id,
          });
        }
        break;
      }

      case 'HATCH': {
        const isSolid = Boolean(e.solid) || e.pattern.trim().toUpperCase() === 'SOLID';
        if (isSolid) {
          const sheetLoops: Point2D[][] = [];
          for (const loop of e.loops) {
            const worldPts = sampleBulgedPolyline(loop.vertices, true, 24);
            if (worldPts.length >= 3) {
              sheetLoops.push(worldPts.map(worldToSheet));
            }
          }
          if (sheetLoops.length > 0) {
            polygons.push({
              loops: sheetLoops,
              fillColor: item.color,
              fillOpacity: options.style === 'monochrome' ? 0.16 : 0.28,
              sourceEntityId: e.id,
            });
          }
        } else {
          const segs = buildHatchPatternSegmentsWorld(e);
          const hatchItem: RenderableItem = {
            ...item,
            lineWidthMm: Math.min(item.lineWidthMm, 0.18),
          };
          for (const seg of segs) {
            pushWorldPolyline(seg, false, hatchItem, false);
          }
        }
        break;
      }

      case 'CENTERMARK': {
        const ext = e.radius + (e.extension ?? e.radius * 0.25);
        pushWorldPolyline(
          [
            { x: e.center.x - ext, y: e.center.y },
            { x: e.center.x + ext, y: e.center.y },
          ],
          false,
          item,
          true
        );
        pushWorldPolyline(
          [
            { x: e.center.x, y: e.center.y - ext },
            { x: e.center.x, y: e.center.y + ext },
          ],
          false,
          item,
          true
        );
        break;
      }

      case 'CENTERLINE': {
        pushWorldPolyline([e.start, e.end], false, item, true);
        break;
      }

      case 'INSERT':
        // Already recursively expanded in collectVisiblePrimitives.
        break;
    }
  }

  const title = options.title?.trim() || 'SmartCut MiniCAD Drawing';
  const unitLabel = auxDoc.units.unit;

  // Sheet border & title block chrome
  if (includeBorder) {
    polylines.push({
      points: [
        { x: frameBox.minX, y: frameBox.minY },
        { x: frameBox.maxX, y: frameBox.minY },
        { x: frameBox.maxX, y: frameBox.maxY },
        { x: frameBox.minX, y: frameBox.maxY },
      ],
      closed: true,
      strokeColor: '#000000',
      lineWidthMm: 0.35,
      isChrome: true,
    });
  }

  if (includeTitleBlock) {
    const stripY = frameBox.maxY - TITLE_STRIP_HEIGHT_MM;
    polylines.push({
      points: [
        { x: frameBox.minX, y: stripY },
        { x: frameBox.maxX, y: stripY },
      ],
      closed: false,
      strokeColor: '#000000',
      lineWidthMm: 0.25,
      isChrome: true,
    });

    const scaleText =
      options.scale === 'fit'
        ? `FIT (1:${(1 / Math.max(effectiveScale, 1e-6)).toFixed(2)})`
        : options.scale;
    const styleText = options.style === 'monochrome' ? 'Monochrome' : 'Layer Colors';
    const metaText = `${options.paper} ${options.orientation === 'landscape' ? 'Landscape' : 'Portrait'} · Scale ${scaleText} · Units: ${unitLabel} · ${styleText}`;

    texts.push(
      {
        x: frameBox.minX + 3,
        y: stripY + 5.5,
        text: title,
        fontSizeMm: 3.4,
        rotationDeg: 0,
        color: '#000000',
        align: 'left',
        isChrome: true,
      },
      {
        x: frameBox.minX + 3,
        y: stripY + 11,
        text: metaText,
        fontSizeMm: 2.3,
        rotationDeg: 0,
        color: '#000000',
        align: 'left',
        isChrome: true,
      },
      {
        x: frameBox.maxX - 3,
        y: stripY + 8.5,
        text: 'SmartCut MiniCAD 2D',
        fontSizeMm: 2.5,
        rotationDeg: 0,
        color: '#000000',
        align: 'right',
        isChrome: true,
      }
    );
  }

  return {
    paper: options.paper,
    orientation: options.orientation,
    paperWidthMm,
    paperHeightMm,
    marginMm,
    printableBox,
    worldBounds,
    scaleOption: options.scale,
    effectiveScale,
    style: options.style,
    title,
    unitLabel,
    entityCount: visibleItems.length,
    polylines,
    polygons,
    texts,
  };
}

// ============================================================================
// Vector PDF Renderer via jsPDF (Strictly Read-Only)
// ============================================================================

function hexToRgb(color: string): [number, number, number] {
  const clean = color.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [r, g, b];
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return [r, g, b];
  }
  return [0, 0, 0];
}

/**
 * Render a composed `PlotSheetModel` into genuine vector PDF bytes using `jsPDF`.
 * Returns a `Uint8Array` beginning with `%PDF-`.
 */
export function renderPlotSheetToPdfBytes(sheet: PlotSheetModel): Uint8Array {
  const doc = new jsPDF({
    orientation: sheet.orientation,
    unit: 'mm',
    format: [sheet.paperWidthMm, sheet.paperHeightMm],
  });

  // 1. Solid hatch polygons with native PDF even-odd cutout paths (`f*`) for islands.
  for (const poly of sheet.polygons) {
    if (poly.loops.length === 0) continue;
    const [r, g, b] = hexToRgb(poly.fillColor);
    doc.saveGraphicsState();
    doc.setFillColor(r, g, b);
    if (poly.fillOpacity < 1) {
      doc.setGState(doc.GState({ opacity: poly.fillOpacity }));
    }
    let hasPath = false;
    for (const loop of poly.loops) {
      if (loop.length < 3) continue;
      doc.moveTo(loop[0].x, loop[0].y);
      for (let i = 1; i < loop.length; i++) {
        doc.lineTo(loop[i].x, loop[i].y);
      }
      doc.close();
      hasPath = true;
    }
    if (hasPath) {
      doc.fillEvenOdd();
    }
    doc.restoreGraphicsState();
  }

  // 2. Vector linework (polylines, arcs, circles, ellipses, splines, hatch strokes, border).
  for (const pl of sheet.polylines) {
    if (pl.points.length < 2) continue;
    const [r, g, b] = hexToRgb(pl.strokeColor);
    doc.setDrawColor(r, g, b);
    doc.setLineWidth(Math.max(0.08, pl.lineWidthMm));
    doc.setLineDashPattern(pl.dashed ? [3, 2] : [], 0);

    const segCount = pl.closed ? pl.points.length : pl.points.length - 1;
    for (let i = 0; i < segCount; i++) {
      const a = pl.points[i];
      const bPt = pl.points[(i + 1) % pl.points.length];
      if (
        !Number.isFinite(a.x) ||
        !Number.isFinite(a.y) ||
        !Number.isFinite(bPt.x) ||
        !Number.isFinite(bPt.y)
      ) {
        continue;
      }
      doc.line(a.x, a.y, bPt.x, bPt.y);
    }
  }

  // Reset line dash state before text.
  doc.setLineDashPattern([], 0);

  // 3. Vector texts (annotations, dimensions, callouts, title block).
  doc.setFont('helvetica', 'normal');
  for (const t of sheet.texts) {
    if (!t.text || !Number.isFinite(t.x) || !Number.isFinite(t.y)) continue;
    const [r, g, b] = hexToRgb(t.color);
    doc.setTextColor(r, g, b);
    const fontSizePt = Math.max(4, Math.min(72, t.fontSizeMm * (72 / 25.4)));
    doc.setFontSize(fontSizePt);
    doc.text(t.text, t.x, t.y, {
      align: t.align,
      ...(Math.abs(t.rotationDeg) > 1e-4 ? { angle: t.rotationDeg } : {}),
    });
  }

  const buffer = doc.output('arraybuffer');
  return new Uint8Array(buffer);
}
