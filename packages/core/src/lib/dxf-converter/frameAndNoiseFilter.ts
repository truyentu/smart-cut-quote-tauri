/**
 * Drawing Frame, Title Block & BOM Table Structural Filter
 *
 * Prevents A0–A4 sheet borders, title blocks, and BOM grids placed on Layer `0`
 * (or any cutting layer) from swallowing all inner cutting parts into one giant
 * "part" during containment clustering.
 *
 * Excluded items are NEVER silently discarded — they are returned as structured
 * `ExcludedNoiseItem[]` so `DwgDxfInspectorModal` renders them unchecked in the
 * "Excluded Frames / BOM Tables" section and lets the user re-check any item in 1 click.
 */

import type {
  BoundingBox,
  Contour,
  DxfTextEntity,
  ExcludedNoiseItem,
  PointTuple,
} from './types';
import { calculateSignedArea, pointInPolygon } from './geometryUtils';
import { computeBoundingBox, bboxContains } from './spatialIndex';
import { UnionFind } from './unionFind';

export interface FrameFilterResult {
  /** Indices into the input `contours` array that are real cutting candidates */
  keptIndices: number[];
  /** Indices excluded as drawing frames or BOM tables */
  excludedIndices: number[];
  /** Structured excluded items for Inspector UI review & 1-click restore */
  excludedItems: ExcludedNoiseItem[];
}

interface ContourGeom {
  index: number;
  contour: Contour;
  polygon: PointTuple[];
  bbox: BoundingBox;
  area: number;
  isAxisRect: boolean;
}

function isAxisAlignedRect(area: number, bbox: BoundingBox): boolean {
  const bboxArea = bbox.width * bbox.height;
  if (bboxArea <= 1e-3 || bbox.width <= 1e-3 || bbox.height <= 1e-3) return false;
  return area / bboxArea >= 0.94;
}

function rectsTouchOnEdge(a: BoundingBox, b: BoundingBox, tol = 2.0): boolean {
  const touchX = Math.abs(a.maxX - b.minX) <= tol || Math.abs(b.maxX - a.minX) <= tol;
  if (touchX) {
    const ov = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
    const minH = Math.min(a.height, b.height);
    if (minH > 0 && ov / minH >= 0.65) return true;
  }
  const touchY = Math.abs(a.maxY - b.minY) <= tol || Math.abs(b.maxY - a.minY) <= tol;
  if (touchY) {
    const ov = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
    const minW = Math.min(a.width, b.width);
    if (minW > 0 && ov / minW >= 0.65) return true;
  }
  return false;
}

function estimatePerimeter(poly: PointTuple[]): number {
  let p = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    p += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return Math.round(p * 100) / 100;
}

function isPointInsideBbox(x: number, y: number, bb: BoundingBox, pad = 0.5): boolean {
  return (
    x >= bb.minX - pad &&
    x <= bb.maxX + pad &&
    y >= bb.minY - pad &&
    y <= bb.maxY + pad
  );
}

function hasTextInsideBbox(bb: BoundingBox, texts: DxfTextEntity[]): boolean {
  return texts.some((t) => isPointInsideBbox(t.position.x, t.position.y, bb, 1.0));
}

function isIsoPaperAspectRatio(w: number, h: number): boolean {
  const ratio = Math.max(w, h) / Math.max(1e-6, Math.min(w, h));
  return ratio >= 1.24 && ratio <= 1.58;
}

function getEntityIdsForContour(contour: Contour, contourIdx: number): string[] {
  return contour.entities.map((e, idx) =>
    e.handle ? `handle-${e.handle}` : `entity-${contourIdx}-${idx}`,
  );
}

/**
 * Detect and separate BOM table grids and A0–A4 drawing frames from real cutting contours.
 */
export function filterDrawingFramesAndTables(
  contours: Contour[],
  polygons: PointTuple[][],
  textEntities: DxfTextEntity[] = [],
): FrameFilterResult {
  const n = contours.length;
  if (n <= 1) {
    return {
      keptIndices: contours.map((_, i) => i),
      excludedIndices: [],
      excludedItems: [],
    };
  }

  // Filter out sheet-metal BEND_NOTE texts so single folded plates with bend callouts
  // are never mistaken for annotated multi-part drawing frames.
  const nonBendTexts = textEntities.filter(
    (t) => (t.layer || '').trim().toUpperCase() !== 'BEND_NOTE',
  );

  const geoms: ContourGeom[] = [];
  for (let i = 0; i < n; i++) {
    const poly = polygons[i];
    const bbox = computeBoundingBox(poly);
    const area = Math.abs(calculateSignedArea(poly));
    geoms.push({
      index: i,
      contour: contours[i],
      polygon: poly,
      bbox,
      area,
      isAxisRect: contours[i].closed && isAxisAlignedRect(area, bbox),
    });
  }

  const excludedMap = new Map<number, ExcludedNoiseItem['reason']>();

  // -------------------------------------------------------------------------
  // Pass 1: Detect BOM Table / Title-Block Grid Cells (`bom_table`)
  // -------------------------------------------------------------------------
  const maxGeomArea = Math.max(...geoms.map((g) => g.area), 1);
  const cellCandidates = geoms.filter(
    (g) =>
      g.isAxisRect &&
      g.area > 10 &&
      g.area <= maxGeomArea * 0.25 &&
      Math.max(g.bbox.width, g.bbox.height) <= 500,
  );

  if (cellCandidates.length >= 4) {
    const uf = new UnionFind(cellCandidates.length);
    for (let i = 0; i < cellCandidates.length; i++) {
      for (let j = i + 1; j < cellCandidates.length; j++) {
        if (rectsTouchOnEdge(cellCandidates[i].bbox, cellCandidates[j].bbox, 2.0)) {
          uf.union(i, j);
        }
      }
    }

    const groups = uf.getGroups();
    for (const memberIdxs of groups.values()) {
      if (memberIdxs.length < 4) continue;
      const cells = memberIdxs.map((idx) => cellCandidates[idx]);
      // Count distinct X columns and Y rows (within 2mm tolerance)
      const uniqueX: number[] = [];
      const uniqueY: number[] = [];
      for (const c of cells) {
        if (!uniqueX.some((x) => Math.abs(x - c.bbox.minX) <= 2.5)) uniqueX.push(c.bbox.minX);
        if (!uniqueY.some((y) => Math.abs(y - c.bbox.minY) <= 2.5)) uniqueY.push(c.bbox.minY);
      }
      const textsInsideCount = cells.filter((c) => hasTextInsideBbox(c.bbox, nonBendTexts)).length;
      const textFillRatio = textsInsideCount / cells.length;

      // A true BOM table / title block grid has >= 2 rows x >= 2 cols and text in >= 40% of cells
      // OR >= 6 touching rectangular cells with text in >= 25% of cells
      if (
        uniqueX.length >= 2 &&
        uniqueY.length >= 2 &&
        ((cells.length >= 4 && textFillRatio >= 0.4) || (cells.length >= 6 && textFillRatio >= 0.25))
      ) {
        for (const c of cells) {
          excludedMap.set(c.index, 'bom_table');
        }
      }
    }
  }

  // Also exclude any single outer table wrapper rectangle whose area closely matches a BOM cluster
  const bomCells = geoms.filter((g) => excludedMap.get(g.index) === 'bom_table');
  if (bomCells.length >= 4) {
    for (const g of geoms) {
      if (excludedMap.has(g.index) || !g.isAxisRect) continue;
      const enclosedBom = bomCells.filter(
        (c) =>
          bboxContains(g.bbox, c.bbox) &&
          pointInPolygon([
            (c.bbox.minX + c.bbox.maxX) / 2,
            (c.bbox.minY + c.bbox.maxY) / 2,
          ], g.polygon),
      );
      if (enclosedBom.length >= 4) {
        const bomAreaSum = enclosedBom.reduce((s, c) => s + c.area, 0);
        if (bomAreaSum / Math.max(g.area, 1) >= 0.8) {
          excludedMap.set(g.index, 'bom_table');
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Pass 2: Detect Outer Drawing Borders / Sheet Frames (`drawing_frame`)
  // -------------------------------------------------------------------------
  // Sort largest-first so double-line outer + inner sheet borders are peeled cleanly
  const sortedByAreaDesc = [...geoms].sort((a, b) => b.area - a.area);

  for (const cand of sortedByAreaDesc) {
    if (excludedMap.has(cand.index)) continue;
    if (!cand.isAxisRect) continue;
    if (Math.max(cand.bbox.width, cand.bbox.height) < 150) continue;

    // Find all non-excluded closed contours strictly contained inside `cand`
    const enclosedAll = geoms.filter(
      (other) =>
        other.index !== cand.index &&
        !excludedMap.has(other.index) &&
        other.contour.closed &&
        bboxContains(cand.bbox, other.bbox) &&
        other.area < cand.area * 0.99 &&
        other.polygon.length >= 3 &&
        pointInPolygon(other.polygon[0], cand.polygon),
    );

    if (enclosedAll.length === 0) continue;

    // Top-level contours directly inside `cand` (not nested inside another enclosed contour)
    const topLevelInner = enclosedAll.filter((inner) => {
      return !enclosedAll.some(
        (maybeParent) =>
          maybeParent.index !== inner.index &&
          maybeParent.area > inner.area &&
          bboxContains(maybeParent.bbox, inner.bbox) &&
          pointInPolygon(inner.polygon[0], maybeParent.polygon),
      );
    });

    // Signal A: Double-line sheet border (outer rect tightly wrapping an inner sheet rect
    // that itself encloses >= 2 parts or BOM cells)
    if (topLevelInner.length === 1 && topLevelInner[0].isAxisRect) {
      const innerRect = topLevelInner[0];
      const wRatio = innerRect.bbox.width / cand.bbox.width;
      const hRatio = innerRect.bbox.height / cand.bbox.height;
      const marginX = (cand.bbox.width - innerRect.bbox.width) / 2;
      const marginY = (cand.bbox.height - innerRect.bbox.height) / 2;
      const innerEnclosedCount = enclosedAll.filter(
        (x) =>
          x.index !== innerRect.index &&
          bboxContains(innerRect.bbox, x.bbox) &&
          pointInPolygon(x.polygon[0], innerRect.polygon),
      ).length;
      const hasBomInside = bomCells.some((c) => bboxContains(cand.bbox, c.bbox));
      if (
        wRatio >= 0.85 &&
        wRatio <= 0.995 &&
        hRatio >= 0.85 &&
        hRatio <= 0.995 &&
        marginX >= 2.0 &&
        marginY >= 2.0 &&
        (innerEnclosedCount >= 2 || hasBomInside)
      ) {
        excludedMap.set(cand.index, 'drawing_frame');
        continue;
      }
    }

    // Signal B: Frame containing a BOM table cluster plus >= 1 cutting part
    const hasBomInside = bomCells.some(
      (c) =>
        bboxContains(cand.bbox, c.bbox) &&
        pointInPolygon([(c.bbox.minX + c.bbox.maxX) / 2, (c.bbox.minY + c.bbox.maxY) / 2], cand.polygon),
    );
    if (hasBomInside && topLevelInner.length >= 1) {
      excludedMap.set(cand.index, 'drawing_frame');
      continue;
    }

    // Signal C: Frame enclosing >= 2 distinct top-level parts AND loose text annotations outside parts
    if (topLevelInner.length >= 2) {
      const partSizedInner = topLevelInner.filter(
        (inner) => Math.max(inner.bbox.width, inner.bbox.height) >= 22,
      );
      const innerAreaSum = topLevelInner.reduce((s, x) => s + x.area, 0);
      const innerCoverage = innerAreaSum / Math.max(cand.area, 1);

      // Count non-bend text entities inside `cand` that sit OUTSIDE every top-level inner part
      const looseTextsInFrame = nonBendTexts.filter((t) => {
        if (!isPointInsideBbox(t.position.x, t.position.y, cand.bbox, 0)) return false;
        if (!pointInPolygon([t.position.x, t.position.y], cand.polygon)) return false;
        return !topLevelInner.some(
          (inner) =>
            isPointInsideBbox(t.position.x, t.position.y, inner.bbox, 0.5) &&
            pointInPolygon([t.position.x, t.position.y], inner.polygon),
        );
      });

      // Check whether at least one inner contour itself has holes (nested depth >= 2 inside cand)
      const hasMultiLevelPartsInside = enclosedAll.length > topLevelInner.length;
      const hasSpecKeywordInLooseText = looseTextsInFrame.some((t) =>
        /(?:sl|s\/l|qty|inox|sus|ss400|ct3|nhom|nhôm|thep|thép|ton|tôn|day|dày|thk|mm|ly|ban ve|bản vẽ|ty le|tỷ lệ|khung|title|material|part|ct-?\d|p\d)/i.test(
          t.content,
        ),
      );

      if (
        partSizedInner.length >= 2 &&
        innerCoverage < 0.72 &&
        (hasMultiLevelPartsInside ||
          hasSpecKeywordInLooseText ||
          (isIsoPaperAspectRatio(cand.bbox.width, cand.bbox.height) && looseTextsInFrame.length >= 1))
      ) {
        excludedMap.set(cand.index, 'drawing_frame');
        continue;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Build final kept / excluded lists
  // -------------------------------------------------------------------------
  const keptIndices: number[] = [];
  const excludedIndices: number[] = [];
  const excludedItems: ExcludedNoiseItem[] = [];

  for (let i = 0; i < n; i++) {
    const reason = excludedMap.get(i);
    if (!reason) {
      keptIndices.push(i);
    } else {
      excludedIndices.push(i);
      const g = geoms[i];
      const w = Math.round(g.bbox.width);
      const h = Math.round(g.bbox.height);
      excludedItems.push({
        id: `excluded-${reason}-${i}`,
        reason,
        label:
          reason === 'drawing_frame'
            ? `Khung bản vẽ (${w}×${h} mm)`
            : reason === 'bom_table'
              ? `Ô bảng kê BOM (${w}×${h} mm)`
              : `Layer ghi chú (${w}×${h} mm)`,
        boundingBox: g.bbox,
        exteriorPolygon: g.polygon,
        holePolygons: [],
        sourceContourIndices: [i],
        originalEntityIds: getEntityIdsForContour(g.contour, i),
        estimatedCutLength: estimatePerimeter(g.polygon),
      });
    }
  }

  // Safety fallback: if somehow EVERY contour was excluded, keep all so user isn't left with 0 parts
  if (keptIndices.length === 0) {
    return {
      keptIndices: contours.map((_, i) => i),
      excludedIndices: [],
      excludedItems: [],
    };
  }

  return { keptIndices, excludedIndices, excludedItems };
}
