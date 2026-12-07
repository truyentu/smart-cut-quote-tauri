/**
 * In-File 2D Geometric Deduplicator (Rotation & Translation Invariant)
 *
 * Groups copy-pasted identical parts within the same DXF/DWG drawing into
 * unique manufacturing SKUs, summing their quantities while guarding against
 * merging shapes with different annotated materials or thicknesses.
 *
 * 100% deterministic offline geometry — zero AI calls.
 */

import type { PointTuple } from '../lib/dxf-converter/types';
import { calculateSignedArea } from '../lib/dxf-converter/geometryUtils';
import {
  calculatePolygonPerimeter,
  type SplitPartResult,
} from './dxfPartSplitterService';
import type { PartCadAnnotation } from './cadTextAnnotationParser';

export interface HoleGeometricSignature {
  area: number;
  perimeter: number;
  distToCentroid: number;
}

export interface PartGeometricSignature {
  outerArea: number;
  outerPerimeter: number;
  obbLong: number;
  obbShort: number;
  holeCount: number;
  holes: HoleGeometricSignature[];
  effectiveBendStrokes: number;
  bendSpans: number[];
}

export interface DeduplicatedPartGroup {
  groupId: string;
  representativePartIndex: number;
  memberPartIndices: number[];
  instanceCount: number;
  suggestedQuantity: number;
  allEntityIds: string[];
  /** Merged annotation from the representative / annotated members */
  mergedAnnotation?: PartCadAnnotation;
  /** Non-empty when CAD had a shared total count equal to instanceCount */
  quantityWarning?: 'shared_total_matches_instances' | 'mixed_group_quantity_note';
  signature: PartGeometricSignature;
}

function polygonCentroid(poly: PointTuple[]): PointTuple {
  if (poly.length === 0) return [0, 0];
  let signedArea2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    const cross = x0 * y1 - x1 * y0;
    signedArea2 += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  if (Math.abs(signedArea2) < 1e-6) {
    let sx = 0;
    let sy = 0;
    for (const [x, y] of poly) {
      sx += x;
      sy += y;
    }
    return [sx / poly.length, sy / poly.length];
  }
  return [cx / (3 * signedArea2), cy / (3 * signedArea2)];
}

/**
 * Andrew's monotone chain 2D convex hull.
 */
function computeConvexHull(points: PointTuple[]): PointTuple[] {
  if (points.length <= 3) return points;
  const sorted = [...points].sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  const cross = (o: PointTuple, a: PointTuple, b: PointTuple) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

  const lower: PointTuple[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: PointTuple[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/**
 * Exact minimum-area Oriented Bounding Box (OBB) dimensions on the convex hull.
 * Fully rotation and translation invariant.
 */
export function computeMinimumObbDimensions(polygon: PointTuple[]): {
  longSide: number;
  shortSide: number;
} {
  if (polygon.length < 2) return { longSide: 0, shortSide: 0 };
  const hull = computeConvexHull(polygon);
  if (hull.length < 2) return { longSide: 0, shortSide: 0 };

  let bestArea = Infinity;
  let bestLong = 0;
  let bestShort = 0;

  for (let i = 0; i < hull.length; i++) {
    const p1 = hull[i];
    const p2 = hull[(i + 1) % hull.length];
    const ex = p2[0] - p1[0];
    const ey = p2[1] - p1[1];
    const len = Math.hypot(ex, ey);
    if (len < 1e-9) continue;

    const ux = ex / len;
    const uy = ey / len;
    const vx = -uy;
    const vy = ux;

    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const [x, y] of hull) {
      const pu = x * ux + y * uy;
      const pv = x * vx + y * vy;
      if (pu < minU) minU = pu;
      if (pu > maxU) maxU = pu;
      if (pv < minV) minV = pv;
      if (pv > maxV) maxV = pv;
    }

    const w = maxU - minU;
    const h = maxV - minV;
    const area = w * h;
    if (area < bestArea) {
      bestArea = area;
      bestLong = Math.max(w, h);
      bestShort = Math.min(w, h);
    }
  }

  return { longSide: bestLong, shortSide: bestShort };
}

export function computePartGeometricSignature(part: SplitPartResult): PartGeometricSignature {
  const outerArea = Math.abs(calculateSignedArea(part.exteriorPolygon));
  const outerPerimeter = calculatePolygonPerimeter(part.exteriorPolygon);
  const { longSide, shortSide } = computeMinimumObbDimensions(part.exteriorPolygon);
  const [cx, cy] = polygonCentroid(part.exteriorPolygon);

  const holes: HoleGeometricSignature[] = part.holePolygons
    .map((h) => {
      const [hx, hy] = polygonCentroid(h);
      return {
        area: Math.abs(calculateSignedArea(h)),
        perimeter: calculatePolygonPerimeter(h),
        distToCentroid: Math.hypot(hx - cx, hy - cy),
      };
    })
    .sort((a, b) =>
      Math.abs(a.area - b.area) > 0.5
        ? a.area - b.area
        : Math.abs(a.perimeter - b.perimeter) > 0.3
          ? a.perimeter - b.perimeter
          : a.distToCentroid - b.distToCentroid,
    );

  const bendSpans = (part.sheetMetalMeta?.bendGroups || [])
    .map((g) => g.spanLengthMm)
    .sort((a, b) => a - b);

  return {
    outerArea,
    outerPerimeter,
    obbLong: longSide,
    obbShort: shortSide,
    holeCount: holes.length,
    holes,
    effectiveBendStrokes: part.sheetMetalMeta?.effectiveBendStrokes ?? 0,
    bendSpans,
  };
}

export function areSignaturesGeometricallyIdentical(
  a: PartGeometricSignature,
  b: PartGeometricSignature,
): boolean {
  if (a.holeCount !== b.holeCount) return false;
  if (a.effectiveBendStrokes !== b.effectiveBendStrokes) return false;
  if (a.bendSpans.length !== b.bendSpans.length) return false;

  const longTol = Math.max(0.35, 0.005 * Math.max(a.obbLong, b.obbLong));
  const shortTol = Math.max(0.35, 0.005 * Math.max(a.obbShort, b.obbShort));
  if (Math.abs(a.obbLong - b.obbLong) > longTol) return false;
  if (Math.abs(a.obbShort - b.obbShort) > shortTol) return false;

  const perimTol = Math.max(0.5, 0.005 * Math.max(a.outerPerimeter, b.outerPerimeter));
  if (Math.abs(a.outerPerimeter - b.outerPerimeter) > perimTol) return false;

  const areaTol = Math.max(1.0, 0.01 * Math.max(a.outerArea, b.outerArea));
  if (Math.abs(a.outerArea - b.outerArea) > areaTol) return false;

  for (let i = 0; i < a.holeCount; i++) {
    const ha = a.holes[i];
    const hb = b.holes[i];
    const hAreaTol = Math.max(0.5, 0.015 * Math.max(ha.area, hb.area));
    const hPerimTol = Math.max(0.35, 0.01 * Math.max(ha.perimeter, hb.perimeter));
    const hDistTol = Math.max(0.8, 0.015 * Math.max(a.obbLong, 10));
    if (Math.abs(ha.area - hb.area) > hAreaTol) return false;
    if (Math.abs(ha.perimeter - hb.perimeter) > hPerimTol) return false;
    if (Math.abs(ha.distToCentroid - hb.distToCentroid) > hDistTol) return false;
  }

  for (let i = 0; i < a.bendSpans.length; i++) {
    const spanTol = Math.max(0.5, 0.01 * Math.max(a.bendSpans[i], b.bendSpans[i]));
    if (Math.abs(a.bendSpans[i] - b.bendSpans[i]) > spanTol) return false;
  }

  return true;
}

/**
 * Two geometrically identical parts must NOT be merged if they carry conflicting
 * explicit thickness or material specifications.
 */
function areAnnotationsCompatibleForMerge(
  a?: PartCadAnnotation,
  b?: PartCadAnnotation,
): boolean {
  if (!a || !b) return true;
  if (
    a.thicknessMm !== undefined &&
    b.thicknessMm !== undefined &&
    Math.abs(a.thicknessMm - b.thicknessMm) > 0.05
  ) {
    return false;
  }
  if (
    a.materialGroupHint &&
    b.materialGroupHint &&
    a.materialGroupHint !== b.materialGroupHint
  ) {
    return false;
  }
  if (
    a.materialGradeHint &&
    b.materialGradeHint &&
    a.materialGradeHint.toUpperCase() !== b.materialGradeHint.toUpperCase()
  ) {
    return false;
  }
  if (
    a.materialMatch.matchedStockId &&
    b.materialMatch.matchedStockId &&
    a.materialMatch.matchedStockId !== b.materialMatch.matchedStockId
  ) {
    return false;
  }
  return true;
}

function mergeGroupAnnotations(
  memberIndices: number[],
  annotations?: PartCadAnnotation[],
): PartCadAnnotation | undefined {
  if (!annotations) return undefined;
  const members = memberIndices
    .map((idx) => annotations[idx])
    .filter((a): a is PartCadAnnotation => Boolean(a));
  if (members.length === 0) return undefined;

  // Pick the most informative member as base (prefer auto_matched, then needs_review, then most evidences)
  const score = (a: PartCadAnnotation) =>
    (a.materialMatch.status === 'auto_matched'
      ? 100
      : a.materialMatch.status === 'needs_review'
        ? 50
        : 0) +
    (a.thicknessMm !== undefined ? 20 : 0) +
    (a.materialGroupHint ? 15 : 0) +
    (a.partCodeHint ? 5 : 0) +
    a.evidences.length;

  const best = [...members].sort((x, y) => score(y) - score(x))[0];
  const uniqueQuotes = Array.from(new Set(members.flatMap((m) => m.rawNoteQuotes)));

  return {
    ...best,
    partIndex: memberIndices[0],
    rawNoteQuotes: uniqueQuotes,
  };
}

/**
 * Deduplicate identical shapes within a single DXF/DWG file while aggregating
 * quantity safely and collecting all underlying entity IDs for multi-instance highlight.
 */
export function deduplicateSplitParts(
  parts: SplitPartResult[],
  annotations?: PartCadAnnotation[],
): DeduplicatedPartGroup[] {
  const signatures = parts.map((p) => computePartGeometricSignature(p));
  const groups: Array<{
    repIdx: number;
    members: number[];
    sig: PartGeometricSignature;
  }> = [];

  for (let i = 0; i < parts.length; i++) {
    const sig = signatures[i];
    const annI = annotations?.[i];
    let matchedGroup: (typeof groups)[number] | undefined;

    for (const grp of groups) {
      if (!areSignaturesGeometricallyIdentical(grp.sig, sig)) continue;
      // Verify compatibility with ALL existing members in the group
      const allCompatible = grp.members.every((mIdx) =>
        areAnnotationsCompatibleForMerge(annotations?.[mIdx], annI),
      );
      if (allCompatible) {
        matchedGroup = grp;
        break;
      }
    }

    if (matchedGroup) {
      matchedGroup.members.push(i);
    } else {
      groups.push({ repIdx: i, members: [i], sig });
    }
  }

  return groups.map((grp, gIdx) => {
    const k = grp.members.length;
    const allEntityIds = Array.from(
      new Set(grp.members.flatMap((idx) => parts[idx].originalEntityIds || [])),
    );
    const mergedAnnotation = mergeGroupAnnotations(grp.members, annotations);

    // Quantity aggregation rules (Spec §3.4)
    const explicitQtys = grp.members
      .map((idx) => annotations?.[idx])
      .filter((a): a is PartCadAnnotation => Boolean(a && a.quantity !== undefined));

    let suggestedQuantity = k;
    let quantityWarning: DeduplicatedPartGroup['quantityWarning'];

    if (k === 1) {
      suggestedQuantity = explicitQtys[0]?.quantity ?? 1;
    } else if (explicitQtys.length === 0) {
      // No individual SL notes -> quantity equals physical instance count
      suggestedQuantity = k;
    } else if (explicitQtys.length === 1) {
      const onlyQty = explicitQtys[0].quantity!;
      if (onlyQty === k) {
        // Classic CAD habit: customer drew k copies AND labeled "SL: k" once
        suggestedQuantity = k;
        quantityWarning = 'shared_total_matches_instances';
      } else {
        // Customer drew k copies and placed a single quantity callout != k
        suggestedQuantity = onlyQty + (k - 1);
        quantityWarning = 'mixed_group_quantity_note';
      }
    } else {
      // Multiple members carry explicit quantities (check if they share the exact same textId!)
      const distinctTextIds = new Set(
        explicitQtys.map((a) => a.quantityTextId || `part-${a.partIndex}`),
      );
      if (distinctTextIds.size === 1 && explicitQtys[0].quantity === k) {
        suggestedQuantity = k;
        quantityWarning = 'shared_total_matches_instances';
      } else {
        suggestedQuantity = grp.members.reduce(
          (sum, idx) => sum + (annotations?.[idx]?.quantity ?? 1),
          0,
        );
      }
    }

    return {
      groupId: `dedup-group-${gIdx}`,
      representativePartIndex: grp.repIdx,
      memberPartIndices: grp.members,
      instanceCount: k,
      suggestedQuantity,
      allEntityIds,
      mergedAnnotation,
      quantityWarning,
      signature: grp.sig,
    };
  });
}
