import { describe, expect, it } from 'vitest';
import type { Point2D } from '../../../lib/dxf-editor/types';
import {
  arcToBulge,
  bulgeToArc,
  bulgedPolygonSignedAreaAndPerimeter,
} from '../bulgeGeometry';
import {
  appendPlineSegment,
  closePlineVertices,
  computePlineArcBulge,
  createOblongSlot,
  createRegularPolygon,
  getPolylineEndTangentAngle,
  getSegmentEndTangentAngle,
  undoLastPlineVertex,
} from '../polygonSlotGeometry';

const dist = (a: Point2D, b: Point2D) => Math.hypot(b.x - a.x, b.y - a.y);

const style = {
  layer: 'CUT',
  color: '#a4e7c2',
  lineType: 'Continuous',
  lineWeight: '0.25',
};

describe('#16 F-POLYGON-REGULAR: createRegularPolygon', () => {
  it('builds an Inscribed hexagon (R=12) with exact vertex radii, bulge=0, and exact area', () => {
    const hex = createRegularPolygon({
      sides: 6,
      mode: 'inscribed',
      center: { x: 20, y: 15 },
      radius: 12,
      angleDeg: 0,
      ...style,
    });

    expect(hex.type).toBe('POLYLINE');
    expect(hex.closed).toBe(true);
    expect(hex.vertices).toHaveLength(6);
    expect(hex.layer).toBe('CUT');
    expect(hex.color).toBe('#a4e7c2');
    expect(hex.lineType).toBe('Continuous');
    expect(hex.lineWeight).toBe('0.25');

    for (const v of hex.vertices) {
      expect(v.bulge).toBe(0);
      expect(dist(v, { x: 20, y: 15 })).toBeCloseTo(12, 7);
    }
    expect(hex.vertices[0].x).toBeCloseTo(32, 7);
    expect(hex.vertices[0].y).toBeCloseTo(15, 7);

    const metrics = bulgedPolygonSignedAreaAndPerimeter(hex.vertices, true);
    expect(metrics.signedArea).toBeGreaterThan(0);
    expect(metrics.area).toBeCloseTo((3 * Math.sqrt(3) * 12 * 12) / 2, 6);
    expect(metrics.perimeter).toBeCloseTo(6 * 12, 6);
  });

  it('builds a Circumscribed Across-Flats hexagon (AF=16 => R_af=8) with exact flat spacing and normal', () => {
    const hex = createRegularPolygon({
      sides: 6,
      mode: 'circumscribed',
      center: { x: 0, y: 0 },
      radius: 8,
      angleDeg: 0,
      ...style,
    });

    expect(hex.closed).toBe(true);
    expect(hex.vertices).toHaveLength(6);

    const expectedRv = 8 / Math.cos(Math.PI / 6);
    for (const v of hex.vertices) {
      expect(v.bulge).toBe(0);
      expect(dist(v, { x: 0, y: 0 })).toBeCloseTo(expectedRv, 7);
    }

    // Every edge midpoint sits at exact apothem distance R_af = 8
    for (let i = 0; i < 6; i++) {
      const p1 = hex.vertices[i];
      const p2 = hex.vertices[(i + 1) % 6];
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      expect(dist(mid, { x: 0, y: 0 })).toBeCloseTo(8, 7);
    }

    // Opposite flats along X measure exactly AF = 16 mm with flat midpoint normal at 0° (+X)
    const xs = hex.vertices.map((v) => v.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(16, 7);
    const rightMid = {
      x: (hex.vertices[5].x + hex.vertices[0].x) / 2,
      y: (hex.vertices[5].y + hex.vertices[0].y) / 2,
    };
    expect(rightMid.x).toBeCloseTo(8, 7);
    expect(rightMid.y).toBeCloseTo(0, 7);

    // Circumscribed square (N=4, R_af=10, angleDeg=0) => exact 20x20 axis-aligned square
    const sq = createRegularPolygon({
      sides: 4,
      mode: 'circumscribed',
      center: { x: 5, y: 5 },
      radius: 10,
      angleDeg: 0,
      ...style,
    });
    const sqMetrics = bulgedPolygonSignedAreaAndPerimeter(sq.vertices, true);
    expect(sqMetrics.area).toBeCloseTo(400, 6);
    expect(Math.max(...sq.vertices.map((v) => v.x)) - Math.min(...sq.vertices.map((v) => v.x))).toBeCloseTo(20, 7);
    expect(Math.max(...sq.vertices.map((v) => v.y)) - Math.min(...sq.vertices.map((v) => v.y))).toBeCloseTo(20, 7);
  });

  it('builds a 2-Point Edge pentagon (N=5) CCW with exact edge lengths and area', () => {
    const pent = createRegularPolygon({
      sides: 5,
      mode: 'edge',
      edgeStart: { x: 10, y: 20 },
      edgeEnd: { x: 30, y: 20 },
      ...style,
    });

    expect(pent.closed).toBe(true);
    expect(pent.vertices).toHaveLength(5);
    expect(pent.vertices[0]).toEqual({ x: 10, y: 20, bulge: 0 });
    expect(pent.vertices[1]).toEqual({ x: 30, y: 20, bulge: 0 });

    for (let i = 0; i < 5; i++) {
      const p1 = pent.vertices[i];
      const p2 = pent.vertices[(i + 1) % 5];
      expect(dist(p1, p2)).toBeCloseTo(20, 7);
      expect(p1.bulge).toBe(0);
    }

    // All vertices lie above y=20 (CCW turn to the left of P1 -> P2)
    expect(pent.vertices[2].y).toBeGreaterThan(20);
    expect(pent.vertices[3].y).toBeGreaterThan(20);

    const metrics = bulgedPolygonSignedAreaAndPerimeter(pent.vertices, true);
    expect(metrics.signedArea).toBeGreaterThan(0);
    expect(metrics.area).toBeCloseTo((5 * 20 * 20) / (4 * Math.tan(Math.PI / 5)), 6);
  });

  it('supports boundary side counts N=3 and N=1024 and rejects invalid polygon parameters', () => {
    const tri = createRegularPolygon({
      sides: 3,
      mode: 'inscribed',
      center: { x: 0, y: 0 },
      radius: 10,
      ...style,
    });
    expect(tri.vertices).toHaveLength(3);

    const fine = createRegularPolygon({
      sides: 1024,
      mode: 'inscribed',
      center: { x: 0, y: 0 },
      radius: 100,
      ...style,
    });
    expect(fine.vertices).toHaveLength(1024);
    expect(
      bulgedPolygonSignedAreaAndPerimeter(fine.vertices, true).perimeter
    ).toBeCloseTo(2 * Math.PI * 100, 2);

    expect(() =>
      createRegularPolygon({
        sides: 2,
        mode: 'inscribed',
        center: { x: 0, y: 0 },
        radius: 10,
        ...style,
      })
    ).toThrow(/\[3, 1024\]/);
    expect(() =>
      createRegularPolygon({
        sides: 1025,
        mode: 'inscribed',
        center: { x: 0, y: 0 },
        radius: 10,
        ...style,
      })
    ).toThrow(/\[3, 1024\]/);
    expect(() =>
      createRegularPolygon({
        sides: 6,
        mode: 'inscribed',
        center: { x: 0, y: 0 },
        radius: 0,
        ...style,
      })
    ).toThrow(/Bán kính/);
    expect(() =>
      createRegularPolygon({
        sides: 5,
        mode: 'edge',
        edgeStart: { x: 10, y: 10 },
        edgeEnd: { x: 10, y: 10 },
        ...style,
      })
    ).toThrow(/Edge/);
  });
});

describe('#19 F-PLINE-ARC-SLOT: PLINE Arc Bulge & Oblong Slot', () => {
  it('computes exact tangent bulge = tan(Δθ/4) for CCW, CW, semicircle, fallback, and degenerate chords', () => {
    // No incoming tangent and no fallback -> CCW semicircle (+1)
    expect(computePlineArcBulge({ x: 0, y: 0 }, { x: 10, y: 0 })).toBe(1);

    // Incoming tangent = 0° (+X), endpoint (10, 10) -> CCW quarter circle (Δθ = +π/2)
    const bCcw90 = computePlineArcBulge({ x: 0, y: 0 }, { x: 10, y: 10 }, 0);
    expect(bCcw90).toBeCloseTo(arcToBulge(Math.PI / 2), 9);
    const arcCcw = bulgeToArc({ x: 0, y: 0 }, { x: 10, y: 10 }, bCcw90)!;
    expect(arcCcw.center.x).toBeCloseTo(0, 7);
    expect(arcCcw.center.y).toBeCloseTo(10, 7);
    expect(arcCcw.radius).toBeCloseTo(10, 7);
    expect(arcCcw.sweep).toBeCloseTo(Math.PI / 2, 7);

    // Incoming tangent = 0° (+X), endpoint (10, -10) -> CW quarter circle (Δθ = -π/2)
    const bCw90 = computePlineArcBulge({ x: 0, y: 0 }, { x: 10, y: -10 }, 0);
    expect(bCw90).toBeCloseTo(arcToBulge(-Math.PI / 2), 9);
    const arcCw = bulgeToArc({ x: 0, y: 0 }, { x: 10, y: -10 }, bCw90)!;
    expect(arcCw.center.x).toBeCloseTo(0, 7);
    expect(arcCw.center.y).toBeCloseTo(-10, 7);
    expect(arcCw.sweep).toBeCloseTo(-Math.PI / 2, 7);

    // Incoming tangent = 0° (+X), endpoint (0, 10) -> CCW semicircle (Δθ = +π, bulge = +1)
    expect(computePlineArcBulge({ x: 0, y: 0 }, { x: 0, y: 10 }, 0)).toBeCloseTo(1, 9);

    // Explicit fallbackDirectionDeg = 90° (+Y) to (10, 10) -> CW quarter circle
    expect(computePlineArcBulge({ x: 0, y: 0 }, { x: 10, y: 10 }, null, 90)).toBeCloseTo(
      arcToBulge(-Math.PI / 2),
      9
    );

    // Collinear continuation (0°) and direct reversal (180°) degrade safely to bulge = 0
    expect(computePlineArcBulge({ x: 0, y: 0 }, { x: 10, y: 0 }, 0)).toBe(0);
    expect(computePlineArcBulge({ x: 10, y: 0 }, { x: 0, y: 0 }, 0)).toBe(0);
    expect(computePlineArcBulge({ x: 5, y: 5 }, { x: 5, y: 5 }, 0)).toBe(0);
  });

  it('builds mixed Line/Arc polyline with G1 tangent continuity, Undo (U), and Close (C)', () => {
    // Build a stadium-like profile: Line (0,0)->(20,0), tangent Arc (20,0)->(20,10), Line (20,10)->(0,10), Close Arc
    let verts = appendPlineSegment([], { x: 0, y: 0 }, { mode: 'line' });
    verts = appendPlineSegment(verts, { x: 20, y: 0 }, { mode: 'line' });
    expect(getPolylineEndTangentAngle(verts)).toBeCloseTo(0, 9);

    verts = appendPlineSegment(verts, { x: 20, y: 10 }, { mode: 'arc' });
    expect(verts[1].bulge).toBeCloseTo(1, 9); // tangent CCW semicircle
    expect(getSegmentEndTangentAngle(verts[1], verts[2], verts[1].bulge)).toBeCloseTo(
      Math.PI,
      9
    );

    // Add an accidental vertex, then Undo (U)
    const withExtra = appendPlineSegment(verts, { x: 5, y: 20 }, { mode: 'arc' });
    expect(withExtra).toHaveLength(4);
    const undone = undoLastPlineVertex(withExtra);
    expect(undone).toHaveLength(3);
    expect(undone[2].bulge).toBe(0);

    // Continue straight to (0, 10) and close with tangent Arc back to (0, 0)
    verts = appendPlineSegment(undone, { x: 0, y: 10 }, { mode: 'line' });
    const closed = closePlineVertices(verts, 'arc');
    expect(closed.closed).toBe(true);
    expect(closed.vertices).toHaveLength(4);
    expect(closed.vertices[3].bulge).toBeCloseTo(1, 9);

    const metrics = bulgedPolygonSignedAreaAndPerimeter(closed.vertices, true);
    expect(metrics.area).toBeCloseTo(20 * 10 + Math.PI * 25, 5);
    expect(metrics.perimeter).toBeCloseTo(40 + 10 * Math.PI, 5);

    // Reject coincident point append
    expect(() =>
      appendPlineSegment(verts, { x: 0, y: 10 }, { mode: 'line' })
    ).toThrow(/trùng/);
  });

  it('creates an oblong sheet-metal SLOT in Center-to-Center and Overall modes with exact area & rotation', () => {
    const slotCC = createOblongSlot({
      center: { x: 50, y: 30 },
      lengthMode: 'centerToCenter',
      length: 24,
      width: 10,
      angleDeg: 30,
      ...style,
    });

    expect(slotCC.type).toBe('POLYLINE');
    expect(slotCC.closed).toBe(true);
    expect(slotCC.vertices).toHaveLength(4);
    expect(slotCC.vertices.map((v) => v.bulge)).toEqual([0, 1, 0, 1]);

    const capRight = bulgeToArc(slotCC.vertices[1], slotCC.vertices[2], slotCC.vertices[1].bulge)!;
    const capLeft = bulgeToArc(slotCC.vertices[3], slotCC.vertices[0], slotCC.vertices[3].bulge)!;
    expect(capRight.radius).toBeCloseTo(5, 7);
    expect(capLeft.radius).toBeCloseTo(5, 7);
    expect(dist(capLeft.center, capRight.center)).toBeCloseTo(24, 7);
    // Cap center axis aligns with 30°
    const axisAngleDeg =
      (Math.atan2(
        capRight.center.y - capLeft.center.y,
        capRight.center.x - capLeft.center.x
      ) *
        180) /
      Math.PI;
    expect(axisAngleDeg).toBeCloseTo(30, 7);

    // Exact oblong area = L_cc * W + π * (W/2)^2, perimeter = 2 * L_cc + π * W
    const metrics = bulgedPolygonSignedAreaAndPerimeter(slotCC.vertices, true);
    expect(metrics.signedArea).toBeGreaterThan(0);
    expect(metrics.area).toBeCloseTo(24 * 10 + Math.PI * 25, 6);
    expect(metrics.perimeter).toBeCloseTo(48 + 10 * Math.PI, 6);

    // Overall mode (L_all = 34, W = 10 => L_cc = 24) produces identical geometry
    const slotOverall = createOblongSlot({
      center: { x: 50, y: 30 },
      lengthMode: 'overall',
      length: 34,
      width: 10,
      angleDeg: 30,
      ...style,
    });
    for (let i = 0; i < 4; i++) {
      expect(slotOverall.vertices[i].x).toBeCloseTo(slotCC.vertices[i].x, 7);
      expect(slotOverall.vertices[i].y).toBeCloseTo(slotCC.vertices[i].y, 7);
      expect(slotOverall.vertices[i].bulge).toBe(slotCC.vertices[i].bulge);
    }
  });

  it('rejects invalid oblong slot dimensions (overall <= width, non-positive width/span, out-of-bounds)', () => {
    expect(() =>
      createOblongSlot({
        center: { x: 0, y: 0 },
        lengthMode: 'overall',
        length: 10,
        width: 10,
        angleDeg: 0,
        ...style,
      })
    ).toThrow(/lớn hơn chiều rộng/i);

    expect(() =>
      createOblongSlot({
        center: { x: 0, y: 0 },
        lengthMode: 'overall',
        length: 8,
        width: 10,
        angleDeg: 0,
        ...style,
      })
    ).toThrow(/lớn hơn chiều rộng/i);

    expect(() =>
      createOblongSlot({
        center: { x: 0, y: 0 },
        lengthMode: 'centerToCenter',
        length: 0,
        width: 10,
        angleDeg: 0,
        ...style,
      })
    ).toThrow(/Center-to-Center/i);

    expect(() =>
      createOblongSlot({
        center: { x: 0, y: 0 },
        lengthMode: 'centerToCenter',
        length: 20,
        width: 0,
        angleDeg: 0,
        ...style,
      })
    ).toThrow(/Width/i);

    expect(() =>
      createOblongSlot({
        center: { x: 999_995, y: 0 },
        lengthMode: 'centerToCenter',
        length: 20,
        width: 10,
        angleDeg: 0,
        ...style,
      })
    ).toThrow(/1\.000\.000/);
  });
});
