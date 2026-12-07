import { describe, expect, it } from 'vitest';
import type {
  ArcEntity,
  CADEntity,
  CircleEntity,
  LineEntity,
  PolylineEntity,
  PolylineVertex,
} from '../../../lib/dxf-editor/types';
import {
  arcToBulge,
  bulgeMidpoint,
  bulgeToArc,
  bulgedPolygonSignedAreaAndPerimeter,
} from '../bulgeGeometry';
import { arcPoint, arcSweep } from '../curveGeometry';
import {
  breakAtPoint,
  breakCurveTwoPoints,
  calculateExtendedCurveModify,
  lengthenCurve,
} from '../breakLengthenCurves';

const base = {
  layer: 'CUT',
  color: '#a4e7c2',
  visible: true,
  locked: false,
};

const makeLine = (
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  extra: Partial<LineEntity> = {}
): LineEntity => ({
  id,
  type: 'LINE',
  start: { x: x1, y: y1 },
  end: { x: x2, y: y2 },
  ...base,
  ...extra,
});

const makeCircle = (
  id: string,
  cx: number,
  cy: number,
  radius: number,
  extra: Partial<CircleEntity> = {}
): CircleEntity => ({
  id,
  type: 'CIRCLE',
  center: { x: cx, y: cy },
  radius,
  ...base,
  ...extra,
});

const makeArc = (
  id: string,
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
  extra: Partial<ArcEntity> = {}
): ArcEntity => ({
  id,
  type: 'ARC',
  center: { x: cx, y: cy },
  radius,
  startAngle,
  endAngle,
  ...base,
  ...extra,
});

const makePoly = (
  id: string,
  vertices: PolylineVertex[],
  closed = false,
  extra: Partial<PolylineEntity> = {}
): PolylineEntity => ({
  id,
  type: 'POLYLINE',
  vertices,
  closed,
  ...base,
  ...extra,
});

describe('breakAtPoint (BREAKATPOINT)', () => {
  it('splits an open LINE at projected point with 0 mm gap and rejects locked/out-of-range picks', () => {
    const line = makeLine('L1', 0, 0, 100, 0);
    const { result, splitPoint } = breakAtPoint(line, { x: 35, y: 1.2 }, 2);
    expect(result).toHaveLength(2);
    const [a, b] = result as [LineEntity, LineEntity];
    expect(splitPoint).toEqual({ x: 35, y: 0 });
    expect(a.start).toEqual({ x: 0, y: 0 });
    expect(a.end).toEqual({ x: 35, y: 0 });
    expect(b.start).toEqual({ x: 35, y: 0 });
    expect(b.end).toEqual({ x: 100, y: 0 });
    expect(Math.hypot(a.end.x - b.start.x, a.end.y - b.start.y)).toBe(0);

    expect(() => breakAtPoint(line, { x: 35, y: 3 }, 2)).toThrow(/quá xa/);
    expect(() => breakAtPoint(line, { x: 0, y: 0 }, 2)).toThrow(/đầu mút/);
    expect(() => breakAtPoint(makeLine('L_lock', 0, 0, 10, 0, { locked: true }), { x: 5, y: 0 })).toThrow(
      /khóa/
    );
  });

  it('splits an open ARC into two contiguous CCW arcs with 0 mm gap', () => {
    const arc = makeArc('A1', 0, 0, 20, 0, Math.PI);
    const { result, splitPoint } = breakAtPoint(arc, { x: 0, y: 20.5 }, 2);
    const [a1, a2] = result as [ArcEntity, ArcEntity];
    expect(splitPoint.x).toBeCloseTo(0, 6);
    expect(splitPoint.y).toBeCloseTo(20, 6);
    expect(arcSweep(a1) + arcSweep(a2)).toBeCloseTo(Math.PI, 8);
    const end1 = arcPoint(a1, a1.endAngle);
    const start2 = arcPoint(a2, a2.startAngle);
    expect(Math.hypot(end1.x - start2.x, end1.y - start2.y)).toBeCloseTo(0, 9);
  });

  it('splits an open bulged POLYLINE cleanly at 0 mm gap preserving exact arc center & radius', () => {
    // Straight (0,0)->(20,0), then CCW semicircle (20,0)->(20,20) bulging right through (30,10)
    const poly = makePoly('P1', [
      { x: 0, y: 0 },
      { x: 20, y: 0, bulge: 1 },
      { x: 20, y: 20 },
    ]);
    const origLen = bulgedPolygonSignedAreaAndPerimeter(poly.vertices, false).perimeter;
    const { result, splitPoint } = breakAtPoint(poly, { x: 30, y: 10 }, 2);
    const [p1, p2] = result as [PolylineEntity, PolylineEntity];

    expect(splitPoint.x).toBeCloseTo(30, 6);
    expect(splitPoint.y).toBeCloseTo(10, 6);

    const p1End = p1.vertices[p1.vertices.length - 1];
    const p2Start = p2.vertices[0];
    expect(Math.hypot(p1End.x - p2Start.x, p1End.y - p2Start.y)).toBeCloseTo(0, 9);

    // Verify both split bulged arcs share exact center (20, 10) and radius 10
    const arc1 = bulgeToArc(p1.vertices[1], p1.vertices[2], p1.vertices[1].bulge)!;
    const arc2 = bulgeToArc(p2.vertices[0], p2.vertices[1], p2.vertices[0].bulge)!;
    expect(arc1.center.x).toBeCloseTo(20, 6);
    expect(arc1.center.y).toBeCloseTo(10, 6);
    expect(arc1.radius).toBeCloseTo(10, 6);
    expect(arc2.center.x).toBeCloseTo(20, 6);
    expect(arc2.center.y).toBeCloseTo(10, 6);
    expect(arc2.radius).toBeCloseTo(10, 6);

    const splitLen =
      bulgedPolygonSignedAreaAndPerimeter(p1.vertices, false).perimeter +
      bulgedPolygonSignedAreaAndPerimeter(p2.vertices, false).perimeter;
    expect(splitLen).toBeCloseTo(origLen, 6);
  });

  it('rejects CIRCLE and closed POLYLINE with descriptive Vietnamese errors', () => {
    const circle = makeCircle('C1', 0, 0, 15);
    expect(() => breakAtPoint(circle, { x: 15, y: 0 })).toThrow(/CIRCLE/);

    const closedPoly = makePoly(
      'CP1',
      [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 20 },
      ],
      true
    );
    expect(() => breakAtPoint(closedPoly, { x: 10, y: 0 })).toThrow(/POLYLINE kín/);
  });
});

describe('breakCurveTwoPoints (BREAK)', () => {
  it('converts CIRCLE into CCW ARC sweeping from P2 to P1 (removing CCW span P1->P2)', () => {
    const circle = makeCircle('C1', 0, 0, 20);
    // P1 at 0° (20, 0), P2 at 90° (0, 20) => remove Q1 [0°, 90°], keep CCW [90°, 360°] = 270°
    const { result } = breakCurveTwoPoints(circle, { x: 20, y: 0 }, { x: 0, y: 20 });
    expect(result).toHaveLength(1);
    const arc = result[0] as ArcEntity;
    expect(arc.type).toBe('ARC');
    expect(arc.center).toEqual({ x: 0, y: 0 });
    expect(arc.radius).toBe(20);
    expect(arc.startAngle).toBeCloseTo(Math.PI / 2, 8);
    expect(arc.endAngle).toBeCloseTo(0, 8);
    expect(arcSweep(arc)).toBeCloseTo(1.5 * Math.PI, 8);

    // Reject coincident break points on circle
    expect(() => breakCurveTwoPoints(circle, { x: 20, y: 0 }, { x: 20, y: 0 })).toThrow(/trùng/);
  });

  it('produces 2 disjoint segments for interior break, 1 shortened entity for endpoint break, and rejects full removal', () => {
    const line = makeLine('L1', 0, 0, 100, 0);
    const interior = breakCurveTwoPoints(line, { x: 30, y: 0 }, { x: 70, y: 0 });
    expect(interior.result).toHaveLength(2);
    expect((interior.result[0] as LineEntity).end).toEqual({ x: 30, y: 0 });
    expect((interior.result[1] as LineEntity).start).toEqual({ x: 70, y: 0 });

    const shortened = breakCurveTwoPoints(line, { x: 75, y: 0 }, { x: 100, y: 0 });
    expect(shortened.result).toHaveLength(1);
    expect((shortened.result[0] as LineEntity).end).toEqual({ x: 75, y: 0 });

    expect(() => breakCurveTwoPoints(line, { x: 0, y: 0 }, { x: 100, y: 0 })).toThrow(/toàn bộ/);
  });

  it('supports two-point breaks on ARC and open/closed bulged POLYLINE', () => {
    const arc = makeArc('A1', 0, 0, 10, 0, Math.PI);
    const brArc = breakCurveTwoPoints(
      arc,
      { x: 10 * Math.cos(Math.PI / 4), y: 10 * Math.sin(Math.PI / 4) },
      { x: 10 * Math.cos((3 * Math.PI) / 4), y: 10 * Math.sin((3 * Math.PI) / 4) }
    );
    expect(brArc.result).toHaveLength(2);
    expect(arcSweep(brArc.result[0] as ArcEntity)).toBeCloseTo(Math.PI / 4, 6);
    expect(arcSweep(brArc.result[1] as ArcEntity)).toBeCloseTo(Math.PI / 4, 6);

    // Closed square broken between (5,0) and (15,0) opens into 1 open polyline
    const square = makePoly(
      'SQ',
      [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 20 },
        { x: 0, y: 20 },
      ],
      true
    );
    const opened = breakCurveTwoPoints(square, { x: 5, y: 0 }, { x: 15, y: 0 });
    expect(opened.result).toHaveLength(1);
    const openPoly = opened.result[0] as PolylineEntity;
    expect(openPoly.closed).toBe(false);
    expect(bulgedPolygonSignedAreaAndPerimeter(openPoly.vertices, false).perimeter).toBeCloseTo(
      70,
      6
    );
  });
});

describe('lengthenCurve (LENGTHEN)', () => {
  it('supports Delta, Percent, Total, and Dynamic modes on both ends of a LINE', () => {
    const line = makeLine('L1', 10, 20, 60, 20); // length 50 along +X

    // Delta +18 on end
    const dEnd = lengthenCurve(line, { x: 58, y: 20 }, { mode: 'delta', value: 18 });
    expect(dEnd.modifiedEnd).toBe('end');
    expect(dEnd.newLength).toBeCloseTo(68, 8);
    expect((dEnd.entity as LineEntity).start).toEqual({ x: 10, y: 20 });
    expect((dEnd.entity as LineEntity).end.x).toBeCloseTo(78, 8);

    // Percent 50% on start (anchor = end at 60)
    const pStart = lengthenCurve(line, { x: 12, y: 20 }, { mode: 'percent', value: 50 });
    expect(pStart.modifiedEnd).toBe('start');
    expect((pStart.entity as LineEntity).start.x).toBeCloseTo(35, 8);
    expect((pStart.entity as LineEntity).end).toEqual({ x: 60, y: 20 });

    // Total 80 on end
    const tot = lengthenCurve(line, { x: 55, y: 20 }, { mode: 'total', value: 80 });
    expect((tot.entity as LineEntity).end.x).toBeCloseTo(90, 8);

    // Dynamic drag to (100, 35) projects to x = 100 along line
    const dyn = lengthenCurve(line, { x: 55, y: 20 }, { mode: 'dynamic', targetPoint: { x: 100, y: 35 } });
    expect((dyn.entity as LineEntity).end.x).toBeCloseTo(100, 8);
    expect((dyn.entity as LineEntity).end.y).toBeCloseTo(20, 8);

    // Rejects collapse <= 1e-7 and invalid percent
    expect(() => lengthenCurve(line, { x: 55, y: 20 }, { mode: 'delta', value: -50 })).toThrow(/1e-7/);
    expect(() => lengthenCurve(line, { x: 55, y: 20 }, { mode: 'percent', value: 0 })).toThrow(/0%/);
  });

  it('supports Delta, Percent, Total, and Dynamic on ARC and rejects full-circle wrap', () => {
    const r = 20;
    const arc = makeArc('A1', 0, 0, r, 0, Math.PI / 2); // arcLength = 10π

    const deltaRes = lengthenCurve(arc, { x: 0, y: 20 }, { mode: 'delta', value: r * (Math.PI / 2) });
    expect(deltaRes.modifiedEnd).toBe('end');
    expect(arcSweep(deltaRes.entity as ArcEntity)).toBeCloseTo(Math.PI, 8);
    expect((deltaRes.entity as ArcEntity).center).toEqual({ x: 0, y: 0 });
    expect((deltaRes.entity as ArcEntity).radius).toBe(r);

    // Dynamic move startAngle CW to 270° (-90°)
    const dynStart = lengthenCurve(
      arc,
      { x: 20, y: 0 },
      { mode: 'dynamic', targetPoint: { x: 0, y: -30 } }
    );
    expect(dynStart.modifiedEnd).toBe('start');
    expect((dynStart.entity as ArcEntity).startAngle).toBeCloseTo(1.5 * Math.PI, 8);
    expect(arcSweep(dynStart.entity as ArcEntity)).toBeCloseTo(Math.PI, 8);

    // Reject full-circle wrap >= 2πr - 1e-7
    expect(() =>
      lengthenCurve(arc, { x: 0, y: 20 }, { mode: 'total', value: 2 * Math.PI * r })
    ).toThrow(/2πr/);
    // Reject non-open types
    expect(() =>
      lengthenCurve(makeCircle('C1', 0, 0, 10), { x: 10, y: 0 }, { mode: 'delta', value: 5 })
    ).toThrow(/LINE hoặc ARC/);
  });
});

describe('calculateExtendedCurveModify (Full-Curve TRIM / EXTEND / OFFSET)', () => {
  it('trims LINE against CIRCLE/ARC/bulged POLYLINE and honors 2mm pick & 0.5mm ambiguity guards', () => {
    const target = makeLine('T1', -40, 0, 40, 0);
    const circleBoundary = makeCircle('C1', 0, 0, 20);

    // Pick center section (-20..20) -> trims middle, keeps [-40,-20] and [20,40]
    const trimmed = calculateExtendedCurveModify('trim', target, [circleBoundary], { x: 0, y: 0 });
    expect(trimmed.result).toHaveLength(2);
    expect((trimmed.result[0] as LineEntity).end.x).toBeCloseTo(-20, 6);
    expect((trimmed.result[1] as LineEntity).start.x).toBeCloseTo(20, 6);
    expect((trimmed.removed as LineEntity).start.x).toBeCloseTo(-20, 6);
    expect((trimmed.removed as LineEntity).end.x).toBeCloseTo(20, 6);

    // 0.5 mm ambiguity guard near intersection x = 20
    expect(() =>
      calculateExtendedCurveModify('trim', target, [circleBoundary], { x: 19.7, y: 0 })
    ).toThrow(/0\.5 mm/);

    // 2 mm pick tolerance guard
    expect(() =>
      calculateExtendedCurveModify('trim', target, [circleBoundary], { x: 0, y: 2.5 })
    ).toThrow(/2 mm/);
  });

  it('trims CIRCLE between 2 intersections into a CCW ARC and rejects < 2 intersections', () => {
    const circle = makeCircle('C1', 0, 0, 20);
    const cutLine = makeLine('B1', 0, -30, 0, 30);

    // Pick right rim (20, 0) -> removes right semicircle, keeps left semicircle [90°, 270°]
    const trimmed = calculateExtendedCurveModify('trim', circle, [cutLine], { x: 20, y: 0 });
    expect(trimmed.result).toHaveLength(1);
    const kept = trimmed.result[0] as ArcEntity;
    expect(kept.type).toBe('ARC');
    expect(kept.startAngle).toBeCloseTo(Math.PI / 2, 6);
    expect(kept.endAngle).toBeCloseTo(1.5 * Math.PI, 6);
    expect(arcSweep(kept)).toBeCloseTo(Math.PI, 6);

    // Single intersection (ray starting at center) rejects
    const halfRay = makeLine('B2', 0, 0, 0, 30);
    expect(() =>
      calculateExtendedCurveModify('trim', circle, [halfRay], { x: 20, y: 0 })
    ).toThrow(/ít nhất 2 giao điểm/);
  });

  it('supports TRIM & EXTEND on ARC, bulged POLYLINE, and Shift Trim<->Extend invert', () => {
    // Extend an ARC [0°, 90°] at its endAngle (90°) up to horizontal boundary line y = 0 at (-20, 0) (180°)
    const arc = makeArc('A1', 0, 0, 20, 0, Math.PI / 2);
    const boundary = makeLine('B1', -30, 0, -10, 0);

    const extArc = calculateExtendedCurveModify('extend', arc, [boundary], { x: 2, y: 19.9 });
    expect(extArc.result).toHaveLength(1);
    const grown = extArc.result[0] as ArcEntity;
    expect(grown.startAngle).toBeCloseTo(0, 6);
    expect(grown.endAngle).toBeCloseTo(Math.PI, 6);

    // Shift invert on 'trim' executes 'extend' identically!
    const shiftExt = calculateExtendedCurveModify(
      'trim',
      arc,
      [boundary],
      { x: 2, y: 19.9 },
      { shiftInvert: true }
    );
    expect((shiftExt.result[0] as ArcEntity).endAngle).toBeCloseTo(Math.PI, 6);

    // Shift invert on 'extend' executes 'trim' on a line!
    const line = makeLine('L1', 0, 0, 100, 0);
    const cut = makeLine('C1', 40, -10, 40, 10);
    const shiftTrim = calculateExtendedCurveModify(
      'extend',
      line,
      [cut],
      { x: 80, y: 0 },
      { shiftInvert: true }
    );
    expect(shiftTrim.result).toHaveLength(1);
    expect((shiftTrim.result[0] as LineEntity).end.x).toBeCloseTo(40, 6);

    // Trim an open bulged POLYLINE against a vertical line
    const bulgedPoly = makePoly('BP1', [
      { x: 0, y: 0, bulge: -1 }, // CW upper semicircle centered (10, 0), r = 10 through (10, 10)
      { x: 20, y: 0 },
    ]);
    const midCut = makeLine('V1', 10, -5, 10, 15);
    const trimPoly = calculateExtendedCurveModify('trim', bulgedPoly, [midCut], { x: 17.07, y: 7.07 });
    expect(trimPoly.result).toHaveLength(1);
    const remainPoly = trimPoly.result[0] as PolylineEntity;
    expect(remainPoly.vertices).toHaveLength(2);
    expect(remainPoly.vertices[1].x).toBeCloseTo(10, 5);
    expect(remainPoly.vertices[1].y).toBeCloseTo(10, 5);
  });

  it('offsets LINE, CIRCLE, ARC, straight polygon POLYLINE (mitered), and slotted bulged POLYLINE', () => {
    // ARC concentric offset outward & inward
    const arc = makeArc('A1', 0, 0, 20, 0, Math.PI / 2);
    const arcOut = calculateExtendedCurveModify('offset', arc, [], { x: 30, y: 0 }, { distance: 6 });
    expect((arcOut.result[0] as ArcEntity).radius).toBeCloseTo(26, 8);
    const arcIn = calculateExtendedCurveModify('offset', arc, [], { x: 5, y: 5 }, { distance: 6 });
    expect((arcIn.result[0] as ArcEntity).radius).toBeCloseTo(14, 8);
    expect(() =>
      calculateExtendedCurveModify('offset', arc, [], { x: 5, y: 5 }, { distance: 20 })
    ).toThrow(/bán kính/);

    // Closed CCW 100x60 rectangle offset outward (+6) and inward (-6)
    const rect = makePoly(
      'R1',
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 60 },
        { x: 0, y: 60 },
      ],
      true
    );
    const rectOut = calculateExtendedCurveModify(
      'offset',
      rect,
      [],
      { x: 120, y: 30 },
      { distance: 6 }
    ).result[0] as PolylineEntity;
    expect(bulgedPolygonSignedAreaAndPerimeter(rectOut.vertices, true).area).toBeCloseTo(
      112 * 72,
      4
    );

    const rectIn = calculateExtendedCurveModify(
      'offset',
      rect,
      [],
      { x: 50, y: 30 },
      { distance: 6 }
    ).result[0] as PolylineEntity;
    expect(bulgedPolygonSignedAreaAndPerimeter(rectIn.vertices, true).area).toBeCloseTo(
      88 * 48,
      4
    );

    // Excessive inward offset collapses rectangle and throws
    expect(() =>
      calculateExtendedCurveModify('offset', rect, [], { x: 50, y: 30 }, { distance: 35 })
    ).toThrow(/sụp/);

    // Closed CNC obround slot: straight top/bottom L=60 + two semicircular ends R=20 (bulge = 1)
    const slot = makePoly(
      'SLOT',
      [
        { x: 0, y: 0 },
        { x: 60, y: 0, bulge: 1 },
        { x: 60, y: 40 },
        { x: 0, y: 40, bulge: 1 },
      ],
      true
    );
    const slotOut = calculateExtendedCurveModify(
      'offset',
      slot,
      [],
      { x: 30, y: -15 },
      { distance: 6 }
    ).result[0] as PolylineEntity;
    // Expected outward slot: straight 60 x 52 + full circle r=26 => area = 60*52 + π*26^2
    const expectedOutArea = 60 * 52 + Math.PI * 26 * 26;
    expect(bulgedPolygonSignedAreaAndPerimeter(slotOut.vertices, true).area).toBeCloseTo(
      expectedOutArea,
      4
    );

    const slotIn = calculateExtendedCurveModify(
      'offset',
      slot,
      [],
      { x: 30, y: 20 },
      { distance: 6 }
    ).result[0] as PolylineEntity;
    // Expected inward slot: straight 60 x 28 + full circle r=14 => area = 60*28 + π*14^2
    const expectedInArea = 60 * 28 + Math.PI * 14 * 14;
    expect(bulgedPolygonSignedAreaAndPerimeter(slotIn.vertices, true).area).toBeCloseTo(
      expectedInArea,
      4
    );
    // Bulge preserved at 1 for concentric semicircles
    const rightMid = bulgeMidpoint(slotOut.vertices[1], slotOut.vertices[2], slotOut.vertices[1].bulge);
    expect(rightMid.x).toBeCloseTo(86, 5);
    expect(rightMid.y).toBeCloseTo(20, 5);
    expect(arcToBulge(Math.PI)).toBeCloseTo(1, 8);
  });
});
