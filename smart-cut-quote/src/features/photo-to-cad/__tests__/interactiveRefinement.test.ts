import { describe, expect, it } from 'vitest';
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
  addManualCircleHole,
  computeBulgeGeometry,
  deleteInnerFeature,
  inspectOuterPolylineCorners,
  moveOuterPolylineSharpVertex,
  offsetOuterPolylineEdge,
  recomputeCadReportAndDxf,
  resizeOuterDimensionsMm,
  setOuterPolylineCornerRadius,
  updateCircleFeature,
  updateSlotDimensions,
} from '../interactive/cadGeometryEdit';
import {
  applyGripDrag,
  buildInteractiveGrips,
  hitTestInteractiveGrip,
} from '../interactive/interactiveGrips';
import { probeMagneticEdgeSnap } from '../interactive/magneticEdgeSnap';

const DEG_TO_RAD = Math.PI / 180;

function rotatePt(p: Point2D, pivot: Point2D, angleDeg: number): Point2D {
  const rad = angleDeg * DEG_TO_RAD;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dx = p.x - pivot.x;
  const dy = p.y - pivot.y;
  return { x: pivot.x + dx * c - dy * s, y: pivot.y + dx * s + dy * c };
}

/**
 * Builds a CW (Y-down) rectangular plate with optional top-left fillet radius `rTL`,
 * rotated by `angleDeg` around its center (matching real tilted workshop parts like `001.jpg`).
 */
function makeTiltedPlate(widthMm: number, heightMm: number, rTL: number, angleDeg: number): PolylinePrimitive {
  const cx = 100;
  const cy = 120;
  const x0 = cx - widthMm * 0.5;
  const y0 = cy - heightMm * 0.5;
  const x1 = cx + widthMm * 0.5;
  const y1 = cy + heightMm * 0.5;

  const rawVerts =
    rTL > 0
      ? [
          { x: x0, y: y0 + rTL, bulge: Math.tan(Math.PI / 8) }, // TL arc start -> end
          { x: x0 + rTL, y: y0 },
          { x: x1, y: y0 },
          { x: x1, y: y1 },
          { x: x0, y: y1 },
        ]
      : [
          { x: x0, y: y0 },
          { x: x1, y: y0 },
          { x: x1, y: y1 },
          { x: x0, y: y1 },
        ];

  return {
    id: 'outer-1',
    type: 'POLYLINE',
    role: 'outer',
    layer: '0',
    closed: true,
    vertices: rawVerts.map((v) => {
      const p = rotatePt(v, { x: cx, y: cy }, angleDeg);
      return v.bulge !== undefined ? { x: p.x, y: p.y, bulge: v.bulge } : { x: p.x, y: p.y };
    }),
  };
}

function makeBaseReport(datumAngleDeg = 0): TraceReport {
  return {
    widthMm: 146.5,
    heightMm: 196.32,
    areaMm2: 20000,
    cutPerimeterMm: 900,
    outerCount: 1,
    holeCount: 0,
    slotCount: 0,
    holes: [],
    warnings: [],
    scaleStatus: 'calibrated-manual',
    designIntent: {
      datumAngleDeg,
      symmetryApplied: true,
      symmetryScore: 0.95,
      symmetryAxisCenterMm: { x: 100, y: 120 },
      symmetryAxisAngleDeg: 90 + datumAngleDeg,
      parallelStripApplied: false,
      solverUsed: 'planegcs',
      equalizedHoleGroups: 1,
      constraintsSummary: [],
    },
  };
}

function makeVerticalStepImage(width: number, height: number, edgeX: number): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Smooth 0.6-px sigmoid step centered at continuous coordinate `edgeX`
      const t = 1 / (1 + Math.exp(-(x - edgeX) / 0.6));
      const v = Math.round(28 + t * 192);
      const idx = (y * width + x) * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }
  return { width, height, data };
}

function makeUniformImage(width: number, height: number, val = 128): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = val;
    data[i * 4 + 1] = val;
    data[i * 4 + 2] = val;
    data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}

describe('Interactive Post-Auto CAD Refinement Engine', () => {
  it('offsets one straight edge on a rotated -3.2 deg plate with R28 fillet while keeping exact 90 deg ortho & G1 tangency', () => {
    const datumAngle = -3.2;
    const plate = makeTiltedPlate(120, 180, 28, datumAngle);
    const report0 = makeBaseReport(datumAngle);
    const init = recomputeCadReportAndDxf([plate], report0);
    expect(init.report.widthMm).toBeCloseTo(120, 2);
    expect(init.report.heightMm).toBeCloseTo(180, 2);

    // Edge index 3 is bottom edge (BR -> BL) in the 5-vertex filleted polyline
    const shifted = offsetOuterPolylineEdge(plate, 3, 5.0);
    const after = recomputeCadReportAndDxf([shifted], init.report);

    expect(after.report.widthMm).toBeCloseTo(120, 2);
    expect(after.report.heightMm).toBeCloseTo(185, 2);

    // Check R28 fillet is strictly preserved with exact G1 tangency
    const corners = inspectOuterPolylineCorners(shifted);
    expect(corners).toHaveLength(4);
    expect(corners[0].radiusMm).toBeCloseTo(28.0, 2);

    // Check all 4 straight sides remain strictly orthogonal (90.00 deg ± 0.01 deg)
    const straightDirs: Point2D[] = [];
    for (let i = 0; i < shifted.vertices.length; i++) {
      if (Math.abs(shifted.vertices[i].bulge ?? 0) > 1e-4) continue;
      const a = shifted.vertices[i];
      const b = shifted.vertices[(i + 1) % shifted.vertices.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      straightDirs.push({ x: (b.x - a.x) / len, y: (b.y - a.y) / len });
    }
    expect(straightDirs).toHaveLength(4);
    for (let i = 0; i < 4; i++) {
      const a = straightDirs[i];
      const b = straightDirs[(i + 1) % 4];
      const angleDeg = Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y))) * (180 / Math.PI);
      expect(angleDeg).toBeCloseTo(90.0, 2);
    }

    // Verify arc geometry G1 tangency: center-to-tangent vector perpendicular to adjacent straight side
    const v0 = shifted.vertices[0];
    const v1 = shifted.vertices[1];
    const v2 = shifted.vertices[2];
    const bg = computeBulgeGeometry(v0, v1, v0.bulge!)!;
    expect(bg.radius).toBeCloseTo(28.0, 2);
    const radToTOut = { x: v1.x - bg.center.x, y: v1.y - bg.center.y };
    const topEdge = { x: v2.x - v1.x, y: v2.y - v1.y };
    const dot =
      (radToTOut.x * topEdge.x + radToTOut.y * topEdge.y) /
      (Math.hypot(radToTOut.x, radToTOut.y) * Math.hypot(topEdge.x, topEdge.y));
    expect(Math.abs(dot)).toBeLessThan(1e-4);
  });

  it('edits fillet radius (R28 -> R35 -> Sharp R0 -> R15) and moves sharp vertices cleanly', () => {
    const plate = makeTiltedPlate(120, 160, 28, 0);

    const grown = setOuterPolylineCornerRadius(plate, 0, 35);
    expect(inspectOuterPolylineCorners(grown)[0].radiusMm).toBeCloseTo(35.0, 2);
    expect(grown.vertices).toHaveLength(5);

    // Collapse to sharp 4-vertex rectangle
    const sharp = setOuterPolylineCornerRadius(grown, 0, 0);
    expect(sharp.vertices).toHaveLength(4);
    expect(inspectOuterPolylineCorners(sharp)[0].radiusMm).toBe(0);

    // Convert sharp corner back into an R15 fillet
    const refilleted = setOuterPolylineCornerRadius(sharp, 0, 15);
    expect(refilleted.vertices).toHaveLength(5);
    expect(inspectOuterPolylineCorners(refilleted)[0].radiusMm).toBeCloseTo(15.0, 2);

    // Move sharp top-right vertex (vertexIndex 2 in 5-vertex polyline) outward by (+10, 0)
    const trOrig = refilleted.vertices[2];
    const moved = moveOuterPolylineSharpVertex(refilleted, 2, { x: trOrig.x + 10, y: trOrig.y });
    expect(inspectOuterPolylineCorners(moved)[0].radiusMm).toBeCloseTo(15.0, 2);
    expect(moved.vertices[2].x).toBeCloseTo(trOrig.x + 10, 2);
  });

  it('resizes outer W/H independently (146.50 x 196.32 -> 146.50 x 196.50) without altering inner Ø80 bore and updates exact area/perimeter/DXF', () => {
    const outer = makeTiltedPlate(146.5, 196.32, 0, 0);
    const bore: CirclePrimitive = {
      id: 'hole-1',
      type: 'CIRCLE',
      role: 'hole',
      layer: '0',
      cx: 100,
      cy: 120,
      r: 40.0,
      source: 'bright-hole',
    };
    const base = recomputeCadReportAndDxf([outer, bore], makeBaseReport(0));
    expect(base.report.widthMm).toBeCloseTo(146.5, 2);
    expect(base.report.heightMm).toBeCloseTo(196.32, 2);

    const resizedPrims = resizeOuterDimensionsMm(base.primitives, base.report, { heightMm: 196.5 });
    const updated = recomputeCadReportAndDxf(resizedPrims, base.report);

    expect(updated.report.widthMm).toBeCloseTo(146.5, 2);
    expect(updated.report.heightMm).toBeCloseTo(196.5, 2);

    // Bore diameter strictly untouched
    const updatedBore = updated.primitives.find((p): p is CirclePrimitive => p.id === 'hole-1')!;
    expect(updatedBore.r * 2).toBeCloseTo(80.0, 4);

    // Exact metrology deltas: ΔArea = 146.50 * 0.18 = 26.37 mm², ΔPerim = 2 * 0.18 = 0.36 mm
    expect(updated.report.areaMm2 - base.report.areaMm2).toBeCloseTo(146.5 * 0.18, 1);
    expect(updated.report.cutPerimeterMm - base.report.cutPerimeterMm).toBeCloseTo(0.36, 2);

    // Valid AC1015 metric DXF regenerated
    expect(updated.dxfText).toContain('AC1015');
    expect(updated.dxfText).toContain('196.50');
    expect(updated.dxfText).toContain('EOF');
  });

  it('supports grouped hole/slot dimension sync, manual hole addition, and outer deletion protection', () => {
    const outer = makeTiltedPlate(146.5, 196.5, 0, 0);
    const holes: CirclePrimitive[] = [
      { id: 'hole-1', type: 'CIRCLE', role: 'hole', layer: '0', cx: 70, cy: 80, r: 5.5, source: 'dark-cavity' },
      { id: 'hole-2', type: 'CIRCLE', role: 'hole', layer: '0', cx: 130, cy: 80, r: 5.5, source: 'dark-cavity' },
      { id: 'hole-3', type: 'CIRCLE', role: 'hole', layer: '0', cx: 100, cy: 120, r: 40.0, source: 'bright-hole' },
    ];
    const slots: SlotPrimitive[] = [
      { id: 'slot-1', type: 'SLOT', role: 'slot', layer: '0', center: { x: 75, y: 185 }, length: 26, width: 8.5, radius: 4.25, angleDeg: 90 },
      { id: 'slot-2', type: 'SLOT', role: 'slot', layer: '0', center: { x: 125, y: 185 }, length: 26, width: 8.5, radius: 4.25, angleDeg: 90 },
    ];
    const prevReport: TraceReport = {
      ...makeBaseReport(0),
      holes: [
        { id: 'hole-1', kind: 'circle', cxMm: 70, cyMm: 80, diameterMm: 11, source: 'dark-cavity', groupId: 'G1' },
        { id: 'hole-2', kind: 'circle', cxMm: 130, cyMm: 80, diameterMm: 11, source: 'dark-cavity', groupId: 'G1' },
        { id: 'hole-3', kind: 'circle', cxMm: 100, cyMm: 120, diameterMm: 80, source: 'bright-hole' },
        { id: 'slot-1', kind: 'slot', cxMm: 75, cyMm: 185, diameterMm: 8.5, lengthMm: 26, widthMm: 8.5, angleDeg: 90, source: 'dark-cavity', groupId: 'S1' },
        { id: 'slot-2', kind: 'slot', cxMm: 125, cyMm: 185, diameterMm: 8.5, lengthMm: 26, widthMm: 8.5, angleDeg: 90, source: 'dark-cavity', groupId: 'S1' },
      ],
    };

    const prims: CadPrimitive[] = [outer, ...holes, ...slots];

    // Sync G1 diameter: hole-1 & hole-2 both become Ø12.5; hole-3 stays Ø80; hole-2 stays at (130, 80)
    const syncedCircles = updateCircleFeature(prims, 'hole-1', { diameterMm: 12.5, cxMm: 72 }, true, prevReport.holes);
    const h1 = syncedCircles.find((p): p is CirclePrimitive => p.id === 'hole-1')!;
    const h2 = syncedCircles.find((p): p is CirclePrimitive => p.id === 'hole-2')!;
    const h3 = syncedCircles.find((p): p is CirclePrimitive => p.id === 'hole-3')!;
    expect(h1.r * 2).toBeCloseTo(12.5, 4);
    expect(h1.cx).toBeCloseTo(72, 4);
    expect(h2.r * 2).toBeCloseTo(12.5, 4);
    expect(h2.cx).toBeCloseTo(130, 4);
    expect(h3.r * 2).toBeCloseTo(80.0, 4);

    // Sync S1 slot dimensions
    const syncedSlots = updateSlotDimensions(syncedCircles, 'slot-1', { lengthMm: 28, widthMm: 9.0 }, true, prevReport.holes);
    const s1 = syncedSlots.find((p): p is SlotPrimitive => p.id === 'slot-1')!;
    const s2 = syncedSlots.find((p): p is SlotPrimitive => p.id === 'slot-2')!;
    expect(s1.length).toBeCloseTo(28, 4);
    expect(s1.width).toBeCloseTo(9.0, 4);
    expect(s2.length).toBeCloseTo(28, 4);
    expect(s2.width).toBeCloseTo(9.0, 4);

    // Add manual circle hole
    const added = addManualCircleHole(syncedSlots, 100, 150, 4.5);
    expect(added.newHoleId).toBe('hole-4');
    expect(added.primitives.some((p) => p.id === 'hole-4')).toBe(true);

    // Delete inner hole succeeds, delete outer contour is blocked
    const afterDelInner = deleteInnerFeature(added.primitives, 'hole-4');
    expect(afterDelInner.some((p) => p.id === 'hole-4')).toBe(false);
    const afterDelOuter = deleteInnerFeature(afterDelInner, 'outer-1');
    expect(afterDelOuter.some((p) => p.id === 'outer-1')).toBe(true);
  });

  it('snaps magnetically to a synthetic crisp step edge within < 0.15 px and stays unsnapped on uniform regions or with Alt', () => {
    const mmPerPx = 0.2;
    const trueEdgeX = 60.25; // pixel coordinate -> 12.05 mm
    const img = makeVerticalStepImage(120, 80, trueEdgeX);

    // Cursor 4.5 px away from edge (at x = 64.75 px = 12.95 mm)
    const snap = probeMagneticEdgeSnap({
      image: img,
      cursorWorldMm: { x: (trueEdgeX + 4.5) * mmPerPx, y: 40 * mmPerPx },
      normalWorld: { x: 1, y: 0 },
      mmPerPx,
      captureRadiusPx: 8,
    });
    expect(snap.snapped).toBe(true);
    const snappedPx = snap.worldPointMm.x / mmPerPx;
    expect(Math.abs(snappedPx - trueEdgeX)).toBeLessThan(0.15);

    // Uniform flat region returns snapped = false
    const flatImg = makeUniformImage(120, 80, 140);
    const flatSnap = probeMagneticEdgeSnap({
      image: flatImg,
      cursorWorldMm: { x: 60 * mmPerPx, y: 40 * mmPerPx },
      normalWorld: { x: 1, y: 0 },
      mmPerPx,
    });
    expect(flatSnap.snapped).toBe(false);
    expect(flatSnap.normalOffsetMm).toBe(0);

    // Alt key bypasses magnetic snap inside applyGripDrag
    const plate = makeTiltedPlate(20, 10, 0, 0);
    // Move plate so right edge sits near x = 12.95 mm
    const shiftedPlate: PolylinePrimitive = {
      ...plate,
      vertices: [
        { x: 2, y: 4 },
        { x: 12.95, y: 4 },
        { x: 12.95, y: 12 },
        { x: 2, y: 12 },
      ],
    };
    const grips = buildInteractiveGrips([shiftedPlate], 0);
    const rightEdgeGrip = grips.find((g) => g.kind === 'edge-offset' && g.edgeVertexIndex === 1)!;

    const dragWithSnap = applyGripDrag({
      baselinePrimitives: [shiftedPlate],
      baselineReport: makeBaseReport(0),
      grip: rightEdgeGrip,
      startWorldMm: rightEdgeGrip.positionMm,
      currentWorldMm: rightEdgeGrip.positionMm,
      magneticSnapEnabled: true,
      altKey: false,
      sourceImage: img,
      mmPerPx,
    });
    expect(dragWithSnap.snapped).toBe(true);
    expect(dragWithSnap.liveBadgeText).toContain('🧲');

    const dragWithAlt = applyGripDrag({
      baselinePrimitives: [shiftedPlate],
      baselineReport: makeBaseReport(0),
      grip: rightEdgeGrip,
      startWorldMm: rightEdgeGrip.positionMm,
      currentWorldMm: rightEdgeGrip.positionMm,
      magneticSnapEnabled: true,
      altKey: true,
      sourceImage: img,
      mmPerPx,
    });
    expect(dragWithAlt.snapped).toBe(false);
  });

  it('builds, hit-tests, and drags all 8 grip kinds cleanly', () => {
    const outer = makeTiltedPlate(120, 160, 20, 0);
    const circle: CirclePrimitive = {
      id: 'hole-1',
      type: 'CIRCLE',
      role: 'hole',
      layer: '0',
      cx: 100,
      cy: 120,
      r: 15,
    };
    const slot: SlotPrimitive = {
      id: 'slot-1',
      type: 'SLOT',
      role: 'slot',
      layer: '0',
      center: { x: 100, y: 175 },
      length: 30,
      width: 10,
      radius: 5,
      angleDeg: 0,
    };
    const prims: CadPrimitive[] = [outer, circle, slot];
    const report = recomputeCadReportAndDxf(prims, makeBaseReport(0)).report;
    const grips = buildInteractiveGrips(prims, 0);

    const kinds = new Set(grips.map((g) => g.kind));
    expect(kinds).toEqual(
      new Set([
        'edge-offset',
        'fillet-radius',
        'corner-vertex',
        'circle-center',
        'circle-rim',
        'slot-center',
        'slot-end',
        'slot-side',
      ])
    );

    // Hit test fillet grip
    const filletGrip = grips.find((g) => g.kind === 'fillet-radius')!;
    const hit = hitTestInteractiveGrip(grips, { x: filletGrip.positionMm.x + 0.3, y: filletGrip.positionMm.y - 0.2 }, 5, 9);
    expect(hit?.id).toBe(filletGrip.id);

    // Drag fillet grip inward -> increases radius
    const filletDrag = applyGripDrag({
      baselinePrimitives: prims,
      baselineReport: report,
      grip: filletGrip,
      startWorldMm: filletGrip.positionMm,
      currentWorldMm: {
        x: filletGrip.positionMm.x + filletGrip.normalWorld!.x * 4,
        y: filletGrip.positionMm.y + filletGrip.normalWorld!.y * 4,
      },
      sourceImage: null,
      mmPerPx: 0.15,
    });
    const newPoly = filletDrag.primitives[0] as PolylinePrimitive;
    expect(inspectOuterPolylineCorners(newPoly)[0].radiusMm).toBeGreaterThan(25);

    // Drag circle-rim -> resizes Ø30 to Ø40
    const rimGrip = grips.find((g) => g.kind === 'circle-rim')!;
    const rimDrag = applyGripDrag({
      baselinePrimitives: prims,
      baselineReport: report,
      grip: rimGrip,
      startWorldMm: rimGrip.positionMm,
      currentWorldMm: { x: circle.cx + 20, y: circle.cy },
      sourceImage: null,
      mmPerPx: 0.15,
    });
    expect((rimDrag.primitives[1] as CirclePrimitive).r * 2).toBeCloseTo(40, 2);

    // Drag slot-end with Shift -> rotates slot to 45 deg
    const slotEndGrip = grips.find((g) => g.kind === 'slot-end' && g.sign === 1)!;
    const slotRotDrag = applyGripDrag({
      baselinePrimitives: prims,
      baselineReport: report,
      grip: slotEndGrip,
      startWorldMm: slotEndGrip.positionMm,
      currentWorldMm: { x: slot.center.x + 15, y: slot.center.y + 15 },
      shiftKey: true,
      sourceImage: null,
      mmPerPx: 0.15,
    });
    const rotatedSlot = slotRotDrag.primitives[2] as SlotPrimitive;
    expect(rotatedSlot.angleDeg).toBeCloseTo(45, 1);

    // Drag slot-side -> widens slot to 14 mm
    const slotSideGrip = grips.find((g) => g.kind === 'slot-side' && g.sign === 1)!;
    const slotSideDrag = applyGripDrag({
      baselinePrimitives: prims,
      baselineReport: report,
      grip: slotSideGrip,
      startWorldMm: slotSideGrip.positionMm,
      currentWorldMm: { x: slot.center.x, y: slot.center.y + 7 },
      sourceImage: null,
      mmPerPx: 0.15,
    });
    expect((slotSideDrag.primitives[2] as SlotPrimitive).width).toBeCloseTo(14, 2);
  });
});
