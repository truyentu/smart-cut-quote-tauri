/**
 * Interactive CAD handle generation, hit-testing, and stateless drag application
 * for the post-auto Photo-to-CAD overlay canvas.
 */

import type {
  CadPrimitive,
  CirclePrimitive,
  Point2D,
  PolylinePrimitive,
  RgbaImage,
  SlotPrimitive,
  TraceReport,
} from '../core/types';
import {
  computeOutwardNormal,
  inspectOuterPolylineCorners,
  moveOuterPolylineSharpVertex,
  offsetOuterPolylineEdge,
  setOuterPolylineCornerRadius,
  updateCircleFeature,
  updateSlotDimensions,
} from './cadGeometryEdit';
import { probeMagneticEdgeSnap } from './magneticEdgeSnap';

const BULGE_EPS = 1e-4;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const SYMMETRY_SNAP_THRESHOLD_MM = 0.8;

export type GripKind =
  | 'edge-offset'
  | 'fillet-radius'
  | 'corner-vertex'
  | 'circle-center'
  | 'circle-rim'
  | 'slot-center'
  | 'slot-end'
  | 'slot-side';

export interface InteractiveGrip {
  id: string;
  kind: GripKind;
  primId: string;
  positionMm: Point2D;
  /** Outward drag normal (for edge-offset, circle-rim, slot-end, slot-side) or inward bisector (for fillet-radius) */
  normalWorld?: Point2D;
  /** Starting vertex index in `poly.vertices` (for `edge-offset`) */
  edgeVertexIndex?: number;
  /** Logical corner index from `inspectOuterPolylineCorners` (for `fillet-radius` / `corner-vertex`) */
  cornerIndex?: number;
  /** Vertex index in `poly.vertices` (for `corner-vertex` / `fillet-radius`) */
  vertexIndex?: number;
  /** Endpoint/side sign (`+1` or `-1`) for `slot-end` / `slot-side` */
  sign?: 1 | -1;
  label?: string;
}

function signedArea(verts: readonly Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

/**
 * Generates interactive drag handles for all cut primitives (`POLYLINE`, `CIRCLE`, `SLOT`).
 */
export function buildInteractiveGrips(
  primitives: readonly CadPrimitive[],
  datumAngleDeg = 0
): InteractiveGrip[] {
  const grips: InteractiveGrip[] = [];

  for (const prim of primitives) {
    if (prim.layer === 'DIM') continue;

    if (prim.type === 'POLYLINE' && prim.role === 'outer' && prim.closed && prim.vertices.length >= 3) {
      const verts = prim.vertices;
      const n = verts.length;
      const windingSign: 1 | -1 = signedArea(verts) >= 0 ? 1 : -1;

      // 1. Straight edge midpoint handles (parallel offset)
      for (let i = 0; i < n; i++) {
        const b = verts[i].bulge ?? 0;
        if (Math.abs(b) > BULGE_EPS) continue;
        const a = verts[i];
        const next = verts[(i + 1) % n];
        if (Math.hypot(next.x - a.x, next.y - a.y) < 1e-4) continue;
        const normal = computeOutwardNormal(a, next, windingSign);
        grips.push({
          id: `${prim.id}:edge:${i}`,
          kind: 'edge-offset',
          primId: prim.id,
          positionMm: { x: (a.x + next.x) * 0.5, y: (a.y + next.y) * 0.5 },
          normalWorld: normal,
          edgeVertexIndex: i,
          label: `Edge ${i + 1}`,
        });
      }

      // 2. Corner fillet handles & sharp vertex handles
      const corners = inspectOuterPolylineCorners(prim);
      for (const c of corners) {
        if (c.radiusMm >= 0.4) {
          grips.push({
            id: `${prim.id}:fillet:${c.cornerIndex}`,
            kind: 'fillet-radius',
            primId: prim.id,
            positionMm: { x: c.midPointMm.x, y: c.midPointMm.y },
            normalWorld: c.bisectorInward,
            cornerIndex: c.cornerIndex,
            vertexIndex: c.vertexIndex,
            label: `R${c.radiusMm.toFixed(1)}`,
          });
        } else {
          grips.push({
            id: `${prim.id}:vertex:${c.vertexIndex}`,
            kind: 'corner-vertex',
            primId: prim.id,
            positionMm: { x: c.virtualCornerMm.x, y: c.virtualCornerMm.y },
            cornerIndex: c.cornerIndex,
            vertexIndex: c.vertexIndex,
            label: `Corner ${c.cornerIndex + 1}`,
          });
        }
      }
      continue;
    }

    if (prim.type === 'CIRCLE') {
      grips.push({
        id: `${prim.id}:center`,
        kind: 'circle-center',
        primId: prim.id,
        positionMm: { x: prim.cx, y: prim.cy },
        label: `Ø${(prim.r * 2).toFixed(1)}`,
      });

      const angles = [0, 90, 180, 270];
      for (let q = 0; q < angles.length; q++) {
        const rad = (datumAngleDeg + angles[q]) * DEG_TO_RAD;
        const nx = Math.cos(rad);
        const ny = Math.sin(rad);
        grips.push({
          id: `${prim.id}:rim:${q}`,
          kind: 'circle-rim',
          primId: prim.id,
          positionMm: { x: prim.cx + nx * prim.r, y: prim.cy + ny * prim.r },
          normalWorld: { x: nx, y: ny },
          label: `Ø${(prim.r * 2).toFixed(1)}`,
        });
      }
      continue;
    }

    if (prim.type === 'SLOT') {
      const rad = prim.angleDeg * DEG_TO_RAD;
      const ux = Math.cos(rad);
      const uy = Math.sin(rad);
      const nx = -uy;
      const ny = ux;
      const halfL = prim.length * 0.5;
      const halfW = prim.width * 0.5;

      grips.push({
        id: `${prim.id}:center`,
        kind: 'slot-center',
        primId: prim.id,
        positionMm: { x: prim.center.x, y: prim.center.y },
        label: `${prim.length.toFixed(1)}×${prim.width.toFixed(1)}`,
      });

      for (const sign of [1, -1] as const) {
        grips.push({
          id: `${prim.id}:end:${sign > 0 ? 'pos' : 'neg'}`,
          kind: 'slot-end',
          primId: prim.id,
          positionMm: {
            x: prim.center.x + ux * halfL * sign,
            y: prim.center.y + uy * halfL * sign,
          },
          normalWorld: { x: ux * sign, y: uy * sign },
          sign,
          label: `L ${prim.length.toFixed(1)}`,
        });

        grips.push({
          id: `${prim.id}:side:${sign > 0 ? 'pos' : 'neg'}`,
          kind: 'slot-side',
          primId: prim.id,
          positionMm: {
            x: prim.center.x + nx * halfW * sign,
            y: prim.center.y + ny * halfW * sign,
          },
          normalWorld: { x: nx * sign, y: ny * sign },
          sign,
          label: `W ${prim.width.toFixed(1)}`,
        });
      }
    }
  }

  return grips;
}

const GRIP_PRIORITY: Record<GripKind, number> = {
  'fillet-radius': 4,
  'edge-offset': 3,
  'circle-rim': 3,
  'slot-end': 3,
  'slot-side': 3,
  'corner-vertex': 2,
  'circle-center': 1,
  'slot-center': 1,
};

/**
 * Finds the closest interactive grip within `hitRadiusPx` screen pixels of `worldMm`.
 */
export function hitTestInteractiveGrip(
  grips: readonly InteractiveGrip[],
  worldMm: Point2D,
  screenScalePxPerMm: number,
  hitRadiusPx = 9
): InteractiveGrip | null {
  const safeScale = Math.max(1e-6, screenScalePxPerMm);
  const maxDistMm = hitRadiusPx / safeScale;

  let best: InteractiveGrip | null = null;
  let bestDist = Infinity;

  for (const g of grips) {
    const d = Math.hypot(worldMm.x - g.positionMm.x, worldMm.y - g.positionMm.y);
    if (d > maxDistMm) continue;

    if (!best) {
      best = g;
      bestDist = d;
      continue;
    }

    // Prefer strictly closer grip; tie-break within 1.5 screen px by manipulation priority
    const tieMm = 1.5 / safeScale;
    if (d + tieMm < bestDist) {
      best = g;
      bestDist = d;
    } else if (Math.abs(d - bestDist) <= tieMm && GRIP_PRIORITY[g.kind] > GRIP_PRIORITY[best.kind]) {
      best = g;
      bestDist = d;
    }
  }

  return best;
}

function snapPointToSymmetryAxis(
  pt: Point2D,
  report: TraceReport,
  allowSnap: boolean
): { point: Point2D; snapped: boolean } {
  if (!allowSnap) return { point: pt, snapped: false };
  const axisOrigin = report.designIntent?.symmetryAxisCenterMm;
  const axisAngleDeg = report.designIntent?.symmetryAxisAngleDeg;
  if (!axisOrigin || axisAngleDeg === undefined || !Number.isFinite(axisAngleDeg)) {
    return { point: pt, snapped: false };
  }
  const rad = axisAngleDeg * DEG_TO_RAD;
  const ax = Math.cos(rad);
  const ay = Math.sin(rad);
  const dx = pt.x - axisOrigin.x;
  const dy = pt.y - axisOrigin.y;
  // Signed perpendicular distance from axis
  const perp = -ay * dx + ax * dy;
  if (Math.abs(perp) <= SYMMETRY_SNAP_THRESHOLD_MM) {
    const proj = ax * dx + ay * dy;
    return {
      point: {
        x: axisOrigin.x + ax * proj,
        y: axisOrigin.y + ay * proj,
      },
      snapped: true,
    };
  }
  return { point: pt, snapped: false };
}

/**
 * Statelessly applies a live grip drag from `baselinePrimitives` & `startWorldMm` to `currentWorldMm`.
 * Supports local 1D sub-pixel magnetic edge snapping (bypassed when `altKey` is held or disabled),
 * symmetry-axis center snapping, `Shift` slot angle rotation, and optional grouped hole syncing.
 */
export function applyGripDrag(opts: {
  baselinePrimitives: readonly CadPrimitive[];
  baselineReport: TraceReport;
  grip: InteractiveGrip;
  startWorldMm: Point2D;
  currentWorldMm: Point2D;
  shiftKey?: boolean;
  altKey?: boolean;
  magneticSnapEnabled?: boolean;
  sourceImage: RgbaImage | null;
  mmPerPx: number;
  syncGroupHoles?: boolean;
}): {
  primitives: CadPrimitive[];
  snapped: boolean;
  liveBadgeText?: string;
  snapPointMm?: Point2D;
} {
  const {
    baselinePrimitives,
    baselineReport,
    grip,
    startWorldMm,
    currentWorldMm,
    shiftKey = false,
    altKey = false,
    magneticSnapEnabled = true,
    sourceImage,
    mmPerPx,
    syncGroupHoles = false,
  } = opts;

  const canMagnetSnap = magneticSnapEnabled && !altKey && sourceImage !== null && mmPerPx > 1e-6;

  switch (grip.kind) {
    case 'edge-offset': {
      const poly = baselinePrimitives.find(
        (p): p is PolylinePrimitive => p.id === grip.primId && p.type === 'POLYLINE'
      );
      if (!poly || grip.edgeVertexIndex === undefined || !grip.normalWorld) {
        return { primitives: [...baselinePrimitives], snapped: false };
      }

      const n = grip.normalWorld;
      const rawDeltaMm = (currentWorldMm.x - startWorldMm.x) * n.x + (currentWorldMm.y - startWorldMm.y) * n.y;
      let finalDeltaMm = rawDeltaMm;
      let snapped = false;
      let snapPointMm: Point2D | undefined;

      if (canMagnetSnap) {
        const candidatePt: Point2D = {
          x: grip.positionMm.x + n.x * rawDeltaMm,
          y: grip.positionMm.y + n.y * rawDeltaMm,
        };
        const probe = probeMagneticEdgeSnap({
          image: sourceImage,
          cursorWorldMm: candidatePt,
          normalWorld: n,
          mmPerPx,
        });
        if (probe.snapped) {
          finalDeltaMm = rawDeltaMm + probe.normalOffsetMm;
          snapped = true;
          snapPointMm = probe.worldPointMm;
        }
      }

      const updatedPoly = offsetOuterPolylineEdge(poly, grip.edgeVertexIndex, finalDeltaMm);
      const primitives = baselinePrimitives.map((p) => (p.id === poly.id ? updatedPoly : p));
      const signStr = finalDeltaMm >= 0 ? '+' : '';
      return {
        primitives,
        snapped,
        snapPointMm,
        liveBadgeText: `Δ ${signStr}${finalDeltaMm.toFixed(1)} mm${snapped ? ' 🧲' : ''}`,
      };
    }

    case 'fillet-radius': {
      const poly = baselinePrimitives.find(
        (p): p is PolylinePrimitive => p.id === grip.primId && p.type === 'POLYLINE'
      );
      if (!poly || grip.cornerIndex === undefined) {
        return { primitives: [...baselinePrimitives], snapped: false };
      }

      const corner = inspectOuterPolylineCorners(poly)[grip.cornerIndex];
      if (!corner) {
        return { primitives: [...baselinePrimitives], snapped: false };
      }

      const dx = currentWorldMm.x - corner.virtualCornerMm.x;
      const dy = currentWorldMm.y - corner.virtualCornerMm.y;
      const dCursor = dx * corner.bisectorInward.x + dy * corner.bisectorInward.y;
      const denom = 1 / Math.max(1e-4, Math.cos(corner.halfTurnRad)) - 1;
      const rawR = dCursor <= 0.15 || denom <= 1e-6 ? 0 : dCursor / denom;
      const clampedR = Math.min(corner.maxRadiusMm, Math.max(0, rawR));

      const updatedPoly = setOuterPolylineCornerRadius(poly, grip.cornerIndex, clampedR);
      const primitives = baselinePrimitives.map((p) => (p.id === poly.id ? updatedPoly : p));
      return {
        primitives,
        snapped: false,
        liveBadgeText: clampedR < 0.4 ? 'Sharp (R0)' : `R${clampedR.toFixed(1)} mm`,
      };
    }

    case 'corner-vertex': {
      const poly = baselinePrimitives.find(
        (p): p is PolylinePrimitive => p.id === grip.primId && p.type === 'POLYLINE'
      );
      if (!poly || grip.vertexIndex === undefined) {
        return { primitives: [...baselinePrimitives], snapped: false };
      }
      const updatedPoly = moveOuterPolylineSharpVertex(poly, grip.vertexIndex, currentWorldMm);
      const primitives = baselinePrimitives.map((p) => (p.id === poly.id ? updatedPoly : p));
      return {
        primitives,
        snapped: false,
        liveBadgeText: `(${currentWorldMm.x.toFixed(1)}, ${currentWorldMm.y.toFixed(1)}) mm`,
      };
    }

    case 'circle-center': {
      const circle = baselinePrimitives.find(
        (p): p is CirclePrimitive => p.id === grip.primId && p.type === 'CIRCLE'
      );
      if (!circle) return { primitives: [...baselinePrimitives], snapped: false };

      const rawPos: Point2D = {
        x: circle.cx + (currentWorldMm.x - startWorldMm.x),
        y: circle.cy + (currentWorldMm.y - startWorldMm.y),
      };
      const sym = snapPointToSymmetryAxis(rawPos, baselineReport, !altKey);
      const primitives = updateCircleFeature(
        baselinePrimitives,
        circle.id,
        { cxMm: sym.point.x, cyMm: sym.point.y },
        false,
        baselineReport.holes
      );
      return {
        primitives,
        snapped: sym.snapped,
        snapPointMm: sym.snapped ? sym.point : undefined,
        liveBadgeText: `Center (${sym.point.x.toFixed(1)}, ${sym.point.y.toFixed(1)})${sym.snapped ? ' ⊕' : ''}`,
      };
    }

    case 'circle-rim': {
      const circle = baselinePrimitives.find(
        (p): p is CirclePrimitive => p.id === grip.primId && p.type === 'CIRCLE'
      );
      if (!circle) return { primitives: [...baselinePrimitives], snapped: false };

      const vx = currentWorldMm.x - circle.cx;
      const vy = currentWorldMm.y - circle.cy;
      const rawR = Math.hypot(vx, vy);
      const radDir: Point2D =
        rawR > 1e-4 ? { x: vx / rawR, y: vy / rawR } : (grip.normalWorld ?? { x: 1, y: 0 });

      let finalR = Math.max(0.25, rawR);
      let snapped = false;
      let snapPointMm: Point2D | undefined;

      if (canMagnetSnap) {
        const probe = probeMagneticEdgeSnap({
          image: sourceImage,
          cursorWorldMm: currentWorldMm,
          normalWorld: radDir,
          mmPerPx,
        });
        if (probe.snapped) {
          finalR = Math.max(0.25, Math.hypot(probe.worldPointMm.x - circle.cx, probe.worldPointMm.y - circle.cy));
          snapped = true;
          snapPointMm = probe.worldPointMm;
        }
      }

      const primitives = updateCircleFeature(
        baselinePrimitives,
        circle.id,
        { diameterMm: finalR * 2 },
        syncGroupHoles,
        baselineReport.holes
      );
      return {
        primitives,
        snapped,
        snapPointMm,
        liveBadgeText: `Ø${(finalR * 2).toFixed(1)} mm${snapped ? ' 🧲' : ''}`,
      };
    }

    case 'slot-center': {
      const slot = baselinePrimitives.find(
        (p): p is SlotPrimitive => p.id === grip.primId && p.type === 'SLOT'
      );
      if (!slot) return { primitives: [...baselinePrimitives], snapped: false };

      const rawPos: Point2D = {
        x: slot.center.x + (currentWorldMm.x - startWorldMm.x),
        y: slot.center.y + (currentWorldMm.y - startWorldMm.y),
      };
      const sym = snapPointToSymmetryAxis(rawPos, baselineReport, !altKey);
      const primitives = updateSlotDimensions(
        baselinePrimitives,
        slot.id,
        { centerMm: sym.point },
        false,
        baselineReport.holes
      );
      return {
        primitives,
        snapped: sym.snapped,
        snapPointMm: sym.snapped ? sym.point : undefined,
        liveBadgeText: `Slot (${sym.point.x.toFixed(1)}, ${sym.point.y.toFixed(1)})${sym.snapped ? ' ⊕' : ''}`,
      };
    }

    case 'slot-end': {
      const slot = baselinePrimitives.find(
        (p): p is SlotPrimitive => p.id === grip.primId && p.type === 'SLOT'
      );
      if (!slot) return { primitives: [...baselinePrimitives], snapped: false };

      const sign = grip.sign ?? 1;
      const vx = currentWorldMm.x - slot.center.x;
      const vy = currentWorldMm.y - slot.center.y;

      if (shiftKey) {
        const distVal = Math.hypot(vx, vy);
        const angleDeg =
          distVal > 1e-4 ? Math.atan2(vy * sign, vx * sign) * RAD_TO_DEG : slot.angleDeg;
        const newLength = Math.max(slot.width, distVal * 2);
        const primitives = updateSlotDimensions(
          baselinePrimitives,
          slot.id,
          { lengthMm: newLength, angleDeg },
          syncGroupHoles,
          baselineReport.holes
        );
        return {
          primitives,
          snapped: false,
          liveBadgeText: `${newLength.toFixed(1)}×${slot.width.toFixed(1)} mm ${angleDeg.toFixed(1)}°`,
        };
      }

      const rad = slot.angleDeg * DEG_TO_RAD;
      const outDir: Point2D = { x: Math.cos(rad) * sign, y: Math.sin(rad) * sign };
      let halfLen = Math.max(slot.width * 0.5, vx * outDir.x + vy * outDir.y);
      let snapped = false;
      let snapPointMm: Point2D | undefined;

      if (canMagnetSnap) {
        const candPt: Point2D = {
          x: slot.center.x + outDir.x * halfLen,
          y: slot.center.y + outDir.y * halfLen,
        };
        const probe = probeMagneticEdgeSnap({
          image: sourceImage,
          cursorWorldMm: candPt,
          normalWorld: outDir,
          mmPerPx,
        });
        if (probe.snapped) {
          halfLen = Math.max(slot.width * 0.5, halfLen + probe.normalOffsetMm);
          snapped = true;
          snapPointMm = probe.worldPointMm;
        }
      }

      const newLength = Math.max(slot.width, halfLen * 2);
      const primitives = updateSlotDimensions(
        baselinePrimitives,
        slot.id,
        { lengthMm: newLength },
        syncGroupHoles,
        baselineReport.holes
      );
      return {
        primitives,
        snapped,
        snapPointMm,
        liveBadgeText: `${newLength.toFixed(1)}×${slot.width.toFixed(1)} mm${snapped ? ' 🧲' : ''}`,
      };
    }

    case 'slot-side': {
      const slot = baselinePrimitives.find(
        (p): p is SlotPrimitive => p.id === grip.primId && p.type === 'SLOT'
      );
      if (!slot) return { primitives: [...baselinePrimitives], snapped: false };

      const sign = grip.sign ?? 1;
      const rad = slot.angleDeg * DEG_TO_RAD;
      const outDir: Point2D = { x: -Math.sin(rad) * sign, y: Math.cos(rad) * sign };
      const vx = currentWorldMm.x - slot.center.x;
      const vy = currentWorldMm.y - slot.center.y;
      let halfW = Math.max(0.25, vx * outDir.x + vy * outDir.y);
      let snapped = false;
      let snapPointMm: Point2D | undefined;

      if (canMagnetSnap) {
        const candPt: Point2D = {
          x: slot.center.x + outDir.x * halfW,
          y: slot.center.y + outDir.y * halfW,
        };
        const probe = probeMagneticEdgeSnap({
          image: sourceImage,
          cursorWorldMm: candPt,
          normalWorld: outDir,
          mmPerPx,
        });
        if (probe.snapped) {
          halfW = Math.max(0.25, halfW + probe.normalOffsetMm);
          snapped = true;
          snapPointMm = probe.worldPointMm;
        }
      }

      const newWidth = Math.max(0.5, halfW * 2);
      const newLength = Math.max(slot.length, newWidth);
      const primitives = updateSlotDimensions(
        baselinePrimitives,
        slot.id,
        { widthMm: newWidth, lengthMm: newLength },
        syncGroupHoles,
        baselineReport.holes
      );
      return {
        primitives,
        snapped,
        snapPointMm,
        liveBadgeText: `${newLength.toFixed(1)}×${newWidth.toFixed(1)} mm${snapped ? ' 🧲' : ''}`,
      };
    }
  }
}
