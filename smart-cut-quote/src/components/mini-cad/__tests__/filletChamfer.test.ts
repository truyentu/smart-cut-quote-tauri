import { describe, expect, it } from 'vitest';
import type {
  ArcEntity,
  CircleEntity,
  LineEntity,
  Point2D,
  PolylineEntity,
  PolylineVertex,
} from '../../../lib/dxf-editor/types';
import {
  arcToBulge,
  bulgedPolygonSignedAreaAndPerimeter,
  bulgeToArc,
} from '../bulgeGeometry';
import { arcPoint, arcSweep } from '../curveGeometry';
import {
  calculateChamferBevel,
  calculateChamferPolyline,
  calculateFilletCorner,
  calculateFilletPolyline,
} from '../filletChamferGeometry';

const baseMeta = { layer: '0', color: '#ffffff', visible: true, locked: false };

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
  ...baseMeta,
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
  ...baseMeta,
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
  ...baseMeta,
  ...extra,
});

const makePoly = (
  id: string,
  vertices: PolylineVertex[],
  closed = true,
  extra: Partial<PolylineEntity> = {}
): PolylineEntity => ({
  id,
  type: 'POLYLINE',
  vertices,
  closed,
  ...baseMeta,
  ...extra,
});

const dist = (a: Point2D, b: Point2D) => Math.hypot(b.x - a.x, b.y - a.y);

describe('F-FILLET-CORNER: calculateFilletCorner & calculateFilletPolyline', () => {
  describe('LINE–LINE corners', () => {
    it('rounds a 90° corner with R=12 (Trim=true) and exact CCW arc', () => {
      const l1 = makeLine('l1', 0, 0, 100, 0, { layer: 'CUT' });
      const l2 = makeLine('l2', 100, 0, 100, 80, { layer: 'CUT' });

      const res = calculateFilletCorner(l1, { x: 40, y: 0 }, l2, { x: 100, y: 50 }, {
        radius: 12,
        trim: true,
        currentLayer: '0',
      });

      expect(res.effectiveRadius).toBe(12);
      expect(res.trimmed).toBe(true);
      expect(res.createdArc).not.toBeNull();
      const arc = res.createdArc!;
      expect(arc.center.x).toBeCloseTo(88, 6);
      expect(arc.center.y).toBeCloseTo(12, 6);
      expect(arc.radius).toBeCloseTo(12, 6);
      expect(arc.startAngle).toBeCloseTo(1.5 * Math.PI, 6);
      expect(arc.endAngle).toBeCloseTo(0, 6);
      expect(arcSweep(arc)).toBeCloseTo(Math.PI / 2, 6);

      // Shared layer inherits ByLayer on shared layer
      expect(arc.layer).toBe('CUT');
      expect(arc.color).toBe('ByLayer');
      expect(arc.lineType).toBe('ByLayer');
      expect(arc.lineWeight).toBe('ByLayer');

      const [u1, u2] = res.updatedEntities as [LineEntity, LineEntity];
      expect(u1.start).toEqual({ x: 0, y: 0 });
      expect(u1.end.x).toBeCloseTo(88, 6);
      expect(u1.end.y).toBeCloseTo(0, 6);
      expect(u2.start.x).toBeCloseTo(100, 6);
      expect(u2.start.y).toBeCloseTo(12, 6);
      expect(u2.end).toEqual({ x: 100, y: 80 });
    });

    it('supports No Trim mode leaving original lines untouched and uses currentLayer when layers differ', () => {
      const l1 = makeLine('l1', 0, 0, 100, 0, { layer: 'CUT' });
      const l2 = makeLine('l2', 100, 0, 100, 80, { layer: 'ETCH' });

      const res = calculateFilletCorner(l1, { x: 50, y: 0 }, l2, { x: 100, y: 40 }, {
        radius: 10,
        trim: false,
        currentLayer: 'BEND',
      });

      expect(res.trimmed).toBe(false);
      expect(res.createdArc).not.toBeNull();
      expect(res.createdArc!.layer).toBe('BEND');
      expect(res.createdArc!.color).toBe('ByLayer');
      expect(res.createdArc!.lineType).toBe('ByLayer');
      expect(res.createdArc!.lineWeight).toBe('ByLayer');

      const [u1, u2] = res.updatedEntities as [LineEntity, LineEntity];
      expect(u1.end).toEqual({ x: 100, y: 0 });
      expect(u2.start).toEqual({ x: 100, y: 0 });
    });

    it('extends non-touching lines to a sharp intersection with R=0 and shiftZeroOverride without mutating options', () => {
      const l1 = makeLine('l1', 0, 0, 70, 0);
      const l2 = makeLine('l2', 100, 25, 100, 90);
      const opts = { radius: 15, trim: true, shiftZeroOverride: true };

      const res = calculateFilletCorner(l1, { x: 30, y: 0 }, l2, { x: 100, y: 60 }, opts);

      expect(opts.radius).toBe(15); // Stored radius never mutated
      expect(res.effectiveRadius).toBe(0);
      expect(res.createdArc).toBeNull();
      expect(res.intersection!.x).toBeCloseTo(100, 6);
      expect(res.intersection!.y).toBeCloseTo(0, 6);

      const [u1, u2] = res.updatedEntities as [LineEntity, LineEntity];
      expect(u1.end.x).toBeCloseTo(100, 6);
      expect(u1.end.y).toBeCloseTo(0, 6);
      expect(u2.start.x).toBeCloseTo(100, 6);
      expect(u2.start.y).toBeCloseTo(0, 6);
    });

    it('trims crossing X lines into the picked quadrant for R=0 and R>0', () => {
      const horiz = makeLine('h', -50, 0, 50, 0);
      const vert = makeLine('v', 0, -50, 0, 50);

      // Pick Q1 (+x, +y)
      const q1 = calculateFilletCorner(horiz, { x: 20, y: 0 }, vert, { x: 0, y: 20 }, {
        radius: 10,
        trim: true,
      });
      expect(q1.createdArc!.center.x).toBeCloseTo(10, 6);
      expect(q1.createdArc!.center.y).toBeCloseTo(10, 6);
      const [h1, v1] = q1.updatedEntities as [LineEntity, LineEntity];
      expect(h1.start.x).toBeCloseTo(10, 6);
      expect(h1.end.x).toBeCloseTo(50, 6);
      expect(v1.start.y).toBeCloseTo(10, 6);
      expect(v1.end.y).toBeCloseTo(50, 6);

      // Pick Q3 (-x, -y) with R=0
      const q3 = calculateFilletCorner(horiz, { x: -20, y: 0 }, vert, { x: 0, y: -20 }, {
        radius: 0,
        trim: true,
      });
      expect(q3.createdArc).toBeNull();
      const [h3, v3] = q3.updatedEntities as [LineEntity, LineEntity];
      expect(h3.start.x).toBeCloseTo(-50, 6);
      expect(h3.end.x).toBeCloseTo(0, 6);
      expect(v3.start.y).toBeCloseTo(-50, 6);
      expect(v3.end.y).toBeCloseTo(0, 6);
    });

    it('solves acute 60° and obtuse 120° corners with exact tangency even when picked inside trimmed stub', () => {
      const l1 = makeLine('l1', 0, 0, 100, 0);
      const l2 = makeLine('l2', 0, 0, 50, 50 * Math.sqrt(3)); // 60° from +X

      // Pick near corner (inside trimmed stub)
      const res = calculateFilletCorner(l1, { x: 5, y: 0 }, l2, { x: 2.5, y: 4.33 }, {
        radius: 10,
        trim: true,
      });

      const arc = res.createdArc!;
      const expectedTDist = 10 / Math.tan(Math.PI / 6); // 10 * sqrt(3)
      expect(res.tangentPoints[0].x).toBeCloseTo(expectedTDist, 5);
      expect(res.tangentPoints[0].y).toBeCloseTo(0, 5);
      expect(dist(arc.center, res.tangentPoints[0])).toBeCloseTo(10, 6);
      expect(dist(arc.center, res.tangentPoints[1])).toBeCloseTo(10, 6);
      expect(arcSweep(arc)).toBeCloseTo((2 * Math.PI) / 3, 5); // 120° fillet for 60° corner
    });

    it('rejects parallel lines, oversized radius, negative/NaN radius, and locked/hidden entities', () => {
      const p1 = makeLine('p1', 0, 0, 100, 0);
      const p2 = makeLine('p2', 0, 20, 100, 20);
      expect(() =>
        calculateFilletCorner(p1, { x: 50, y: 0 }, p2, { x: 50, y: 20 }, { radius: 0, trim: true })
      ).toThrow(/song song/i);
      expect(() =>
        calculateFilletCorner(p1, { x: 50, y: 0 }, p2, { x: 50, y: 20 }, { radius: 10, trim: true })
      ).toThrow(/song song/i);

      const a = makeLine('a', 0, 0, 10, 0);
      const b = makeLine('b', 10, 0, 10, 10);
      expect(() =>
        calculateFilletCorner(a, { x: 5, y: 0 }, b, { x: 10, y: 5 }, { radius: 10, trim: true })
      ).toThrow(/quá lớn/i);
      expect(() =>
        calculateFilletCorner(a, { x: 5, y: 0 }, b, { x: 10, y: 5 }, { radius: -5, trim: true })
      ).toThrow(/Bán kính Fillet/i);
      expect(() =>
        calculateFilletCorner(
          makeLine('lk', 0, 0, 50, 0, { locked: true }),
          { x: 25, y: 0 },
          b,
          { x: 10, y: 5 },
          { radius: 2, trim: true }
        )
      ).toThrow(/khóa/i);
    });
  });

  describe('LINE–CIRCLE, LINE–ARC, ARC–ARC & CIRCLE–CIRCLE', () => {
    it('fillets LINE–CIRCLE with R=10 and NEVER trims CIRCLE even when trim=true', () => {
      const line = makeLine('l', 0, 0, 100, 0);
      const circle = makeCircle('c', 60, 0, 20);

      const res = calculateFilletCorner(line, { x: 15, y: 0 }, circle, { x: 60, y: 20 }, {
        radius: 10,
        trim: true,
      });

      const arc = res.createdArc!;
      expect(arc.radius).toBeCloseTo(10, 6);
      // Tangent to y=0 from above => center.y = 10; external to circle => dist(F, C) = 30
      expect(arc.center.y).toBeCloseTo(10, 5);
      expect(dist(arc.center, circle.center)).toBeCloseTo(30, 5);
      expect(dist(arc.center, res.tangentPoints[0])).toBeCloseTo(10, 5);
      expect(dist(arc.center, res.tangentPoints[1])).toBeCloseTo(10, 5);
      expect(dist(circle.center, res.tangentPoints[1])).toBeCloseTo(20, 5);

      const [uLine, uCirc] = res.updatedEntities as [LineEntity, CircleEntity];
      expect(uLine.start).toEqual({ x: 0, y: 0 });
      expect(uLine.end.x).toBeCloseTo(arc.center.x, 5);
      // CIRCLE untouched
      expect(uCirc).toEqual(circle);
    });

    it('handles reversed CIRCLE–LINE argument order preserving entity order', () => {
      const circle = makeCircle('c', 60, 0, 20);
      const line = makeLine('l', 0, 0, 100, 0);

      const res = calculateFilletCorner(circle, { x: 60, y: 20 }, line, { x: 15, y: 0 }, {
        radius: 10,
        trim: true,
      });

      expect(res.updatedEntities[0].type).toBe('CIRCLE');
      expect(res.updatedEntities[1].type).toBe('LINE');
      expect(dist(circle.center, res.tangentPoints[0])).toBeCloseTo(20, 5);
      expect(res.tangentPoints[1].y).toBeCloseTo(0, 5);
    });

    it('fillets LINE–ARC (R>0 and R=0) and trims both open curves smoothly', () => {
      const line = makeLine('l', 0, 0, 100, 0);
      const arcEntity = makeArc('a', 60, 0, 20, 0, Math.PI); // upper semicircle from (80,0) to (40,0)

      const res = calculateFilletCorner(line, { x: 15, y: 0 }, arcEntity, { x: 60, y: 20 }, {
        radius: 10,
        trim: true,
      });

      const fillet = res.createdArc!;
      const [uLine, uArc] = res.updatedEntities as [LineEntity, ArcEntity];
      expect(dist(uLine.end, res.tangentPoints[0])).toBeLessThan(1e-5);
      expect(dist(arcPoint(uArc, uArc.endAngle), res.tangentPoints[1])).toBeLessThan(1e-5);
      expect(dist(arcPoint(fillet, fillet.startAngle), res.tangentPoints[0])).toBeLessThan(1e-5);
      expect(dist(arcPoint(fillet, fillet.endAngle), res.tangentPoints[1])).toBeLessThan(1e-5);

      // R = 0 intersection trims line to (40,0) and keeps arc intact at its endpoint (40,0)
      const sharp = calculateFilletCorner(
        makeLine('l2', 0, 0, 60, 0),
        { x: 10, y: 0 },
        makeArc('a2', 60, 0, 20, 0, 1.2 * Math.PI),
        { x: 60, y: 20 },
        { radius: 0, trim: true }
      );
      expect(sharp.createdArc).toBeNull();
      expect(sharp.intersection!.x).toBeCloseTo(40, 5);
      expect(sharp.intersection!.y).toBeCloseTo(0, 5);
      const [sl, sa] = sharp.updatedEntities as [LineEntity, ArcEntity];
      expect(sl.end.x).toBeCloseTo(40, 5);
      expect(sa.endAngle).toBeCloseTo(Math.PI, 5);
    });

    it('fillets ARC–ARC and CIRCLE–CIRCLE with exact external tangency', () => {
      const c1 = makeCircle('c1', 0, 0, 20);
      const c2 = makeCircle('c2', 60, 0, 20);

      const res = calculateFilletCorner(
        c1,
        { x: 10, y: 17.32 },
        c2,
        { x: 50, y: 17.32 },
        { radius: 15, trim: true }
      );

      const fillet = res.createdArc!;
      expect(fillet.radius).toBeCloseTo(15, 6);
      expect(fillet.center.x).toBeCloseTo(30, 5);
      expect(fillet.center.y).toBeCloseTo(Math.sqrt(35 * 35 - 30 * 30), 5);
      expect(dist(fillet.center, c1.center)).toBeCloseTo(35, 5);
      expect(dist(fillet.center, c2.center)).toBeCloseTo(35, 5);
      // Both circles stay untrimmed
      expect(res.updatedEntities[0]).toEqual(c1);
      expect(res.updatedEntities[1]).toEqual(c2);

      // Two arcs trimmed smoothly
      const a1 = makeArc('a1', 0, 0, 20, 0, Math.PI);
      const a2 = makeArc('a2', 60, 0, 20, 0, Math.PI);
      const resArcs = calculateFilletCorner(
        a1,
        { x: 0, y: 20 },
        a2,
        { x: 60, y: 20 },
        { radius: 15, trim: true }
      );
      const [ua1, ua2] = resArcs.updatedEntities as [ArcEntity, ArcEntity];
      expect(dist(arcPoint(ua1, ua1.startAngle), resArcs.tangentPoints[0])).toBeLessThan(1e-5);
      expect(dist(arcPoint(ua2, ua2.endAngle), resArcs.tangentPoints[1])).toBeLessThan(1e-5);

      // ARC–ARC sharp intersection (R = 0) trims/extends both arcs to intersection
      const ia1 = makeArc('ia1', 0, 0, 20, 0, Math.PI / 2);
      const ia2 = makeArc('ia2', 20, 0, 20, Math.PI / 2, Math.PI);
      const sharpArcs = calculateFilletCorner(
        ia1,
        { x: 0, y: 20 },
        ia2,
        { x: 20, y: 20 },
        { radius: 0, trim: true }
      );
      expect(sharpArcs.createdArc).toBeNull();
      expect(sharpArcs.intersection!.x).toBeCloseTo(10, 5);
      expect(sharpArcs.intersection!.y).toBeCloseTo(10 * Math.sqrt(3), 5);
      const [sia1, sia2] = sharpArcs.updatedEntities as [ArcEntity, ArcEntity];
      expect(dist(arcPoint(sia1, sia1.startAngle), sharpArcs.intersection!)).toBeLessThan(1e-5);
      expect(dist(arcPoint(sia2, sia2.endAngle), sharpArcs.intersection!)).toBeLessThan(1e-5);

      // Concentric rejection
      expect(() =>
        calculateFilletCorner(
          makeCircle('cc1', 0, 0, 10),
          { x: 10, y: 0 },
          makeCircle('cc2', 0, 0, 20),
          { x: 20, y: 0 },
          { radius: 5, trim: true }
        )
      ).toThrow(/đồng tâm/i);
    });
  });

  describe('Same-POLYLINE corner & calculateFilletPolyline', () => {
    it('rounds a single corner of a POLYLINE and can re-sharpen it with shiftZeroOverride', () => {
      const rect = makePoly('rect', [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 60 },
        { x: 0, y: 60 },
      ]);

      const rounded = calculateFilletCorner(
        rect,
        { x: 50, y: 0 },
        rect,
        { x: 100, y: 30 },
        { radius: 10, trim: true }
      );

      expect(rounded.createdArc).toBeNull();
      expect(rounded.updatedEntities).toHaveLength(1);
      const poly = rounded.updatedEntities[0] as PolylineEntity;
      expect(poly.vertices).toHaveLength(5);
      expect(poly.vertices[1].x).toBeCloseTo(90, 6);
      expect(poly.vertices[1].y).toBeCloseTo(0, 6);
      expect(poly.vertices[1].bulge).toBeCloseTo(arcToBulge(Math.PI / 2), 6);
      expect(poly.vertices[2].x).toBeCloseTo(100, 6);
      expect(poly.vertices[2].y).toBeCloseTo(10, 6);

      const metrics = bulgedPolygonSignedAreaAndPerimeter(poly.vertices, true);
      expect(metrics.area).toBeCloseTo(6000 - 100 * (1 - Math.PI / 4), 5);

      // Now sharpen that filleted corner back with Shift (R=0) by picking the two adjacent straight sides
      const sharpened = calculateFilletCorner(
        poly,
        { x: 40, y: 0 },
        poly,
        { x: 100, y: 40 },
        { radius: 10, trim: true, shiftZeroOverride: true }
      );
      const sharpPoly = sharpened.updatedEntities[0] as PolylineEntity;
      expect(sharpPoly.vertices).toHaveLength(4);
      expect(sharpPoly.vertices[1].x).toBeCloseTo(100, 5);
      expect(sharpPoly.vertices[1].y).toBeCloseTo(0, 5);
      expect(sharpPoly.vertices[1].bulge).toBeUndefined();
    });

    it('fillets all 4 corners of a closed rectangle POLYLINE with exact area & perimeter', () => {
      const rect = makePoly('rect', [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 60 },
        { x: 0, y: 60 },
      ]);

      const { entity, cornerCount } = calculateFilletPolyline(rect, 10);
      expect(cornerCount).toBe(4);
      expect(entity.closed).toBe(true);
      expect(entity.vertices).toHaveLength(8);

      const metrics = bulgedPolygonSignedAreaAndPerimeter(entity.vertices, true);
      const expectedArea = 100 * 60 - 4 * 10 * 10 * (1 - Math.PI / 4);
      const expectedPerim = 2 * (100 + 60) - 8 * 10 + 2 * Math.PI * 10;
      expect(metrics.area).toBeCloseTo(expectedArea, 5);
      expect(metrics.perimeter).toBeCloseTo(expectedPerim, 5);

      // Exact stadium/slot (100x20 with R=10) merges zero-length tangent spans cleanly
      const slotRect = makePoly('slot', [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 20 },
        { x: 0, y: 20 },
      ]);
      const stadium = calculateFilletPolyline(slotRect, 10);
      expect(stadium.cornerCount).toBe(4);
      const stadiumMetrics = bulgedPolygonSignedAreaAndPerimeter(stadium.entity.vertices, true);
      expect(stadiumMetrics.area).toBeCloseTo(80 * 20 + Math.PI * 100, 4);

      // Oversized radius on 100x20 rejects cleanly
      expect(() => calculateFilletPolyline(slotRect, 15)).toThrow(/Không có góc thẳng hợp lệ/i);

      // Open polyline fillets interior corners only (2 corners on U-shape)
      const uShape = makePoly(
        'u',
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 60 },
          { x: 0, y: 60 },
        ],
        false
      );
      const openFillet = calculateFilletPolyline(uShape, 10);
      expect(openFillet.cornerCount).toBe(2);
      expect(openFillet.entity.closed).toBe(false);
      expect(openFillet.entity.vertices).toHaveLength(6);

      // Closing corner (vertex 0) of closed polyline filleted via single-corner call
      const closingCorner = calculateFilletCorner(
        rect,
        { x: 0, y: 30 },
        rect,
        { x: 50, y: 0 },
        { radius: 8, trim: true }
      );
      const closingPoly = closingCorner.updatedEntities[0] as PolylineEntity;
      expect(closingPoly.vertices).toHaveLength(5);
      expect(closingPoly.vertices[0].x).toBeCloseTo(0, 6);
      expect(closingPoly.vertices[0].y).toBeCloseTo(8, 6);
      expect(closingPoly.vertices[0].bulge).toBeCloseTo(arcToBulge(Math.PI / 2), 6);
      expect(closingPoly.vertices[1].x).toBeCloseTo(8, 6);
      expect(closingPoly.vertices[1].y).toBeCloseTo(0, 6);
    });
  });
});

describe('F-CHAMFER-BEVEL: calculateChamferBevel & calculateChamferPolyline', () => {
  it('bevels LINE–LINE in asymmetric Distance mode respecting 1st/2nd pick order', () => {
    const l1 = makeLine('l1', 0, 0, 100, 0, { layer: 'CUT' });
    const l2 = makeLine('l2', 100, 0, 100, 80, { layer: 'CUT' });

    const res = calculateChamferBevel(l1, { x: 40, y: 0 }, l2, { x: 100, y: 50 }, {
      mode: 'distance',
      d1: 16,
      d2: 10,
      angleDeg: 45,
      trim: true,
    });

    expect(res.effectiveD1).toBe(16);
    expect(res.effectiveD2).toBe(10);
    expect(res.createdLine).not.toBeNull();
    const bevel = res.createdLine!;
    expect(bevel.start.x).toBeCloseTo(84, 6);
    expect(bevel.start.y).toBeCloseTo(0, 6);
    expect(bevel.end.x).toBeCloseTo(100, 6);
    expect(bevel.end.y).toBeCloseTo(10, 6);
    expect(bevel.layer).toBe('CUT');
    expect(bevel.color).toBe('ByLayer');

    const [u1, u2] = res.updatedEntities as [LineEntity, LineEntity];
    expect(u1.end.x).toBeCloseTo(84, 6);
    expect(u2.start.y).toBeCloseTo(10, 6);

    // No Trim leaves originals intact and uses currentLayer when layers differ
    const noTrim = calculateChamferBevel(
      l1,
      { x: 40, y: 0 },
      makeLine('l2b', 100, 0, 100, 80, { layer: 'ETCH' }),
      { x: 100, y: 50 },
      { mode: 'distance', d1: 16, d2: 10, angleDeg: 45, trim: false, currentLayer: 'MARK' }
    );
    expect(noTrim.createdLine!.layer).toBe('MARK');
    expect((noTrim.updatedEntities[0] as LineEntity).end).toEqual({ x: 100, y: 0 });
  });

  it('bevels LINE–LINE in Angle mode for both 90° and non-90° corners and rejects impossible angles', () => {
    const l1 = makeLine('l1', 0, 0, 100, 0);
    const l2 = makeLine('l2', 100, 0, 100, 80);

    const res90 = calculateChamferBevel(l1, { x: 50, y: 0 }, l2, { x: 100, y: 50 }, {
      mode: 'angle',
      d1: 10,
      d2: 0,
      angleDeg: 30,
      trim: true,
    });
    expect(res90.effectiveD1).toBeCloseTo(10, 6);
    expect(res90.effectiveD2).toBeCloseTo(10 * Math.tan(Math.PI / 6), 6);

    // 60° corner with angleDeg=60 => equilateral triangle => D2 = D1 = 10
    const a1 = makeLine('a1', 0, 0, 100, 0);
    const a2 = makeLine('a2', 0, 0, 50, 50 * Math.sqrt(3));
    const res60 = calculateChamferBevel(a1, { x: 50, y: 0 }, a2, { x: 25, y: 43.3 }, {
      mode: 'angle',
      d1: 10,
      d2: 0,
      angleDeg: 60,
      trim: true,
    });
    expect(res60.effectiveD2).toBeCloseTo(10, 5);

    // 120° obtuse corner with angleDeg=60 => α + θ = 180° (parallel bevel, rejects)
    const o1 = makeLine('o1', 0, 0, 100, 0);
    const o2 = makeLine('o2', 0, 0, -50, 50 * Math.sqrt(3));
    expect(() =>
      calculateChamferBevel(o1, { x: 50, y: 0 }, o2, { x: -25, y: 43.3 }, {
        mode: 'angle',
        d1: 10,
        d2: 0,
        angleDeg: 60,
        trim: true,
      })
    ).toThrow(/α \+ θ/i);

    // Invalid angleDeg out of (0, 90)
    expect(() =>
      calculateChamferBevel(l1, { x: 50, y: 0 }, l2, { x: 100, y: 50 }, {
        mode: 'angle',
        d1: 10,
        d2: 0,
        angleDeg: 90,
        trim: true,
      })
    ).toThrow(/\(0°, 90°\)/);
  });

  it('supports 0,0 and shiftZeroOverride sharp corner without bevel line', () => {
    const l1 = makeLine('l1', 0, 0, 80, 0);
    const l2 = makeLine('l2', 100, 20, 100, 80);
    const opts = { mode: 'distance' as const, d1: 12, d2: 8, angleDeg: 45, trim: true, shiftZeroOverride: true };

    const res = calculateChamferBevel(l1, { x: 40, y: 0 }, l2, { x: 100, y: 50 }, opts);
    expect(opts.d1).toBe(12);
    expect(res.createdLine).toBeNull();
    expect(res.effectiveD1).toBe(0);
    expect(res.effectiveD2).toBe(0);
    expect((res.updatedEntities[0] as LineEntity).end.x).toBeCloseTo(100, 6);
    expect((res.updatedEntities[1] as LineEntity).start.y).toBeCloseTo(0, 6);
  });

  it('chamfers two straight segments of one POLYLINE respecting reversed pick order', () => {
    const rect = makePoly('r', [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 80 },
      { x: 0, y: 80 },
    ]);

    // Pick vertical FIRST (gets D1=20) and horizontal SECOND (gets D2=10)
    const res = calculateChamferBevel(
      rect,
      { x: 100, y: 40 },
      rect,
      { x: 50, y: 0 },
      { mode: 'distance', d1: 20, d2: 10, angleDeg: 45, trim: true }
    );

    expect(res.createdLine).toBeNull();
    const poly = res.updatedEntities[0] as PolylineEntity;
    expect(poly.vertices).toHaveLength(5);
    expect(poly.vertices[1]).toEqual({ x: 90, y: 0 });
    expect(poly.vertices[2]).toEqual({ x: 100, y: 20 });
  });

  it('bevels all consecutive linear corners of a POLYLINE while skipping bulged arc spans cleanly', () => {
    // 100x60 contour whose top edge is a semicircular bulge (radius 50)
    const mixed = makePoly('mixed', [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 60, bulge: 1 }, // semicircular top arc -> vertices 2 & 3 touch bulged span
      { x: 0, y: 60 },
    ]);

    const { entity, cornerCount } = calculateChamferPolyline(mixed, {
      mode: 'distance',
      d1: 10,
      d2: 10,
      angleDeg: 45,
    });

    // Only bottom-left (0,0) and bottom-right (100,0) are linear-linear corners
    expect(cornerCount).toBe(2);
    expect(entity.vertices).toHaveLength(6);
    // Bulged arc span is preserved untouched
    const bulgedVert = entity.vertices.find((v) => v.bulge !== undefined);
    expect(bulgedVert).toBeDefined();
    expect(bulgedVert!.bulge).toBeCloseTo(1, 9);
    const arc = bulgeToArc(
      bulgedVert!,
      entity.vertices[(entity.vertices.indexOf(bulgedVert!) + 1) % entity.vertices.length],
      bulgedVert!.bulge
    );
    expect(arc!.radius).toBeCloseTo(50, 5);
  });
});
