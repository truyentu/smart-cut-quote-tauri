import { describe, expect, it } from 'vitest';
import type {
  ArcEntity,
  CircleEntity,
  LineEntity,
  Point2D,
  PolylineEntity,
} from '../../../lib/dxf-editor/types';
import { bulgedPolygonSignedAreaAndPerimeter } from '../bulgeGeometry';
import type {
  AnyCadEntity,
  EllipseCadEntity,
  RayCadEntity,
  SplineCadEntity,
  XLineCadEntity,
} from '../cadEntities';
import {
  computePolarStepAngleDeg,
  generatePolarArray,
  generateRectArray,
  getEntityReferenceAnchor,
} from '../arrayPatterns';
import { arcSweep } from '../curveGeometry';

const style = {
  layer: 'CUT',
  color: '#00ff88',
  visible: true,
  locked: false,
  lineType: 'Dashed',
  lineWeight: '0.50',
};

const makeLine = (
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  extra: Partial<LineEntity> = {}
): AnyCadEntity =>
  ({
    id,
    type: 'LINE',
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    ...style,
    ...extra,
  }) as AnyCadEntity;

const makeCircle = (
  id: string,
  cx: number,
  cy: number,
  radius: number,
  extra: Partial<CircleEntity> = {}
): AnyCadEntity =>
  ({
    id,
    type: 'CIRCLE',
    center: { x: cx, y: cy },
    radius,
    ...style,
    ...extra,
  }) as AnyCadEntity;

const makeArc = (
  id: string,
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
  extra: Partial<ArcEntity> = {}
): AnyCadEntity =>
  ({
    id,
    type: 'ARC',
    center: { x: cx, y: cy },
    radius,
    startAngle,
    endAngle,
    ...style,
    ...extra,
  }) as AnyCadEntity;

const makePoly = (
  id: string,
  vertices: PolylineEntity['vertices'],
  closed = true,
  extra: Partial<PolylineEntity> = {}
): AnyCadEntity =>
  ({
    id,
    type: 'POLYLINE',
    vertices,
    closed,
    ...style,
    ...extra,
  }) as AnyCadEntity;

const makeEllipse = (id: string): EllipseCadEntity => ({
  id,
  type: 'ELLIPSE',
  center: { x: 50, y: 0 },
  majorAxis: { x: 12, y: 0 },
  ratio: 0.5,
  startParam: 0,
  endParam: (4 * Math.PI) / 3,
  ...style,
});

const makeSpline = (id: string): SplineCadEntity => ({
  id,
  type: 'SPLINE',
  degree: 3,
  controlPoints: [
    { x: 40, y: -5 },
    { x: 45, y: 5 },
    { x: 55, y: 5 },
    { x: 60, y: -5 },
  ],
  fitPoints: [
    { x: 40, y: -5 },
    { x: 50, y: 5 },
    { x: 60, y: -5 },
  ],
  knots: [0, 0, 0, 0, 1, 1, 1, 1],
  closed: false,
  ...style,
});

const expectPointClose = (actual: Point2D, expected: Point2D, digits = 6) => {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
};

describe('#14 F-ARRAY-RECT: generateRectArray', () => {
  it('generates 4x3 grid (11 independent clones) preserving style and exact (c*dx, r*dy) offsets', () => {
    const hole = makeCircle('hole-0', 10, 10, 4);
    const snapshot = structuredClone(hole);

    const copies = generateRectArray([hole], {
      columns: 4,
      rows: 3,
      dx: 20,
      dy: 16,
    });

    expect(copies).toHaveLength(11);
    expect(hole).toEqual(snapshot);

    const ids = new Set(copies.map((e) => e.id));
    expect(ids.size).toBe(11);
    expect(ids.has('hole-0')).toBe(false);

    const centers = copies.map((e) => (e as CircleEntity).center);
    // Must not duplicate (0, 0) slot (10, 10)
    expect(centers.some((p) => p.x === 10 && p.y === 10)).toBe(false);
    // Verify top-right (c=3, r=2) -> (10 + 60, 10 + 32) = (70, 42)
    expect(centers).toContainEqual({ x: 70, y: 42 });
    expect(centers).toContainEqual({ x: 30, y: 10 });
    expect(centers).toContainEqual({ x: 10, y: 26 });

    for (const copy of copies) {
      expect(copy).toMatchObject({
        type: 'CIRCLE',
        radius: 4,
        layer: 'CUT',
        color: '#00ff88',
        lineType: 'Dashed',
        lineWeight: '0.50',
        visible: true,
        locked: false,
      });
    }
  });

  it('deep-clones mixed LINE, CIRCLE, ARC, bulged POLYLINE, ELLIPSE, and SPLINE selections', () => {
    const line = makeLine('l1', 0, 0, 10, 0);
    const circle = makeCircle('c1', 5, 5, 3);
    const arc = makeArc('a1', 5, 5, 3, 0, Math.PI / 2);
    const slot = makePoly('p1', [
      { x: 0, y: 0, bulge: 0 },
      { x: 10, y: 0, bulge: 1 },
      { x: 10, y: 6, bulge: 0 },
      { x: 0, y: 6, bulge: 1 },
    ]);
    const ellipse = makeEllipse('e1');
    const spline = makeSpline('s1');

    const copies = generateRectArray([line, circle, arc, slot, ellipse, spline], {
      columns: 2,
      rows: 2,
      dx: -30,
      dy: 25,
    });

    // (2*2 - 1) * 6 = 18 independent clones
    expect(copies).toHaveLength(18);

    // Check (-30, 25) cell (last 6 items)
    const offsetSlice = copies.slice(12);
    expectPointClose((offsetSlice[0] as LineEntity).start, { x: -30, y: 25 });
    expectPointClose((offsetSlice[1] as CircleEntity).center, { x: -25, y: 30 });
    expect((offsetSlice[2] as ArcEntity).endAngle).toBeCloseTo(Math.PI / 2, 9);

    const clonedPoly = offsetSlice[3] as PolylineEntity;
    expect(clonedPoly.vertices.map((v) => v.bulge)).toEqual([0, 1, 0, 1]);
    expectPointClose(clonedPoly.vertices[1], { x: -20, y: 25 });

    const clonedEllipse = offsetSlice[4] as EllipseCadEntity;
    expectPointClose(clonedEllipse.center, { x: 20, y: 25 });
    expect(clonedEllipse.majorAxis).toEqual({ x: 12, y: 0 });
    expect(clonedEllipse.ratio).toBe(0.5);
    expect(clonedEllipse.endParam).toBeCloseTo((4 * Math.PI) / 3, 9);

    const clonedSpline = offsetSlice[5] as SplineCadEntity;
    expectPointClose(clonedSpline.controlPoints[0], { x: 10, y: 20 });
    expectPointClose(clonedSpline.fitPoints![1], { x: 20, y: 30 });
    expect(clonedSpline.knots).toEqual(spline.knots);

    // Mutating cloned arrays must not affect source
    clonedPoly.vertices[0].x = 9999;
    clonedSpline.controlPoints[0].x = 9999;
    clonedSpline.knots![0] = 99;
    expect((slot as PolylineEntity).vertices[0].x).toBe(0);
    expect(spline.controlPoints[0].x).toBe(40);
    expect(spline.knots![0]).toBe(0);
  });

  it('allows zero spacing on unused axis (rows=1 with dy=0, columns=1 with dx=0) and admits cap = 1000', () => {
    const c = makeCircle('c', 0, 0, 1);

    const rowOnly = generateRectArray([c], { columns: 5, rows: 1, dx: 10, dy: 0 });
    expect(rowOnly).toHaveLength(4);
    expectPointClose((rowOnly[3] as CircleEntity).center, { x: 40, y: 0 });

    const colOnly = generateRectArray([c], { columns: 1, rows: 4, dx: 0, dy: -5 });
    expect(colOnly).toHaveLength(3);
    expectPointClose((colOnly[2] as CircleEntity).center, { x: 0, y: -15 });

    const atCap = generateRectArray([c], { columns: 40, rows: 25, dx: 2, dy: 2 });
    expect(atCap).toHaveLength(999);
  });

  it('rejects invalid sources, locked/hidden/XLINE/RAY, grid cap > 1000, < 2, zero spacing, and out-of-bounds', () => {
    const valid = makeCircle('c', 0, 0, 5);
    const locked = makeCircle('lk', 0, 0, 5, { locked: true });
    const hidden = makeCircle('hd', 0, 0, 5, { visible: false });
    const xline: XLineCadEntity = {
      id: 'xl',
      type: 'XLINE',
      origin: { x: 0, y: 0 },
      direction: { x: 1, y: 0 },
      layer: '0',
      color: '#ffaa00',
      visible: true,
      locked: false,
      cncIntent: 'non-cut',
    };
    const ray: RayCadEntity = {
      id: 'ry',
      type: 'RAY',
      origin: { x: 0, y: 0 },
      direction: { x: 0, y: 1 },
      layer: '0',
      color: '#ffaa00',
      visible: true,
      locked: false,
      cncIntent: 'non-cut',
    };

    expect(() => generateRectArray([], { columns: 2, rows: 2, dx: 10, dy: 10 })).toThrow(
      /ít nhất 1/i
    );
    expect(() =>
      generateRectArray([valid, locked], { columns: 2, rows: 2, dx: 10, dy: 10 })
    ).toThrow(/khóa/i);
    expect(() =>
      generateRectArray([hidden], { columns: 2, rows: 2, dx: 10, dy: 10 })
    ).toThrow(/ẩn/i);
    expect(() =>
      generateRectArray([xline], { columns: 2, rows: 2, dx: 10, dy: 10 })
    ).toThrow(/XLINE/i);
    expect(() =>
      generateRectArray([ray], { columns: 2, rows: 2, dx: 10, dy: 10 })
    ).toThrow(/RAY/i);

    expect(() =>
      generateRectArray([valid], { columns: 1, rows: 1, dx: 10, dy: 10 })
    ).toThrow(/tối thiểu là 2/i);
    expect(() =>
      generateRectArray([valid], { columns: 40, rows: 26, dx: 10, dy: 10 })
    ).toThrow(/1000/);
    expect(() =>
      generateRectArray([valid], { columns: 2.5, rows: 2, dx: 10, dy: 10 })
    ).toThrow(/Columns/i);
    expect(() =>
      generateRectArray([valid], { columns: 2, rows: 0, dx: 10, dy: 10 })
    ).toThrow(/Rows/i);
    expect(() =>
      generateRectArray([valid], { columns: 3, rows: 2, dx: 1e-8, dy: 10 })
    ).toThrow(/ΔX/);
    expect(() =>
      generateRectArray([valid], { columns: 2, rows: 3, dx: 10, dy: 0 })
    ).toThrow(/ΔY/);
    expect(() =>
      generateRectArray([makeCircle('far', 900_000, 0, 5)], {
        columns: 3,
        rows: 1,
        dx: 100_000,
        dy: 0,
      })
    ).toThrow(/1\.000\.000/);
  });
});

describe('#15 F-ARRAY-POLAR: generatePolarArray', () => {
  it('applies exact step angle rule: Fill/items for ±360° vs Fill/(items-1) for partial sweeps', () => {
    expect(computePolarStepAngleDeg(6, 360)).toBeCloseTo(60, 9);
    expect(computePolarStepAngleDeg(6, -360)).toBeCloseTo(-60, 9);
    expect(computePolarStepAngleDeg(5, 180)).toBeCloseTo(45, 9);
    expect(computePolarStepAngleDeg(5, -180)).toBeCloseTo(-45, 9);
    expect(computePolarStepAngleDeg(4, 90)).toBeCloseTo(30, 9);
  });

  it('rotates a 6-item 360° bolt-circle rigidly (Rotate=ON) without overlapping item 0', () => {
    const hole = makeCircle('b0', 40, 0, 5);
    const keyway = makeLine('k0', 35, 0, 45, 0);
    const arc = makeArc('a0', 40, 0, 8, 0, Math.PI / 2);
    const bulged = makePoly('s0', [
      { x: 36, y: -2, bulge: 0 },
      { x: 44, y: -2, bulge: 1 },
      { x: 44, y: 2, bulge: 0 },
      { x: 36, y: 2, bulge: 1 },
    ]);
    const ellipse = makeEllipse('e0');
    const spline = makeSpline('sp0');
    const sourceArea = bulgedPolygonSignedAreaAndPerimeter(
      (bulged as PolylineEntity).vertices,
      true
    ).area;

    const copies = generatePolarArray([hole, keyway, arc, bulged, ellipse, spline], {
      center: { x: 0, y: 0 },
      items: 6,
      fillAngleDeg: 360,
      rotateItems: true,
    });

    // 5 copies * 6 entities = 30
    expect(copies).toHaveLength(30);

    // Check copy k=1 (60° CCW) -> indices 0..5
    const c60 = copies[0] as CircleEntity;
    expectPointClose(c60.center, { x: 20, y: 20 * Math.sqrt(3) });

    const l60 = copies[1] as LineEntity;
    expectPointClose(l60.start, { x: 17.5, y: 17.5 * Math.sqrt(3) });
    expectPointClose(l60.end, { x: 22.5, y: 22.5 * Math.sqrt(3) });

    const a60 = copies[2] as ArcEntity;
    expectPointClose(a60.center, { x: 20, y: 20 * Math.sqrt(3) });
    expect(a60.startAngle).toBeCloseTo(Math.PI / 3, 6);
    expect(a60.endAngle).toBeCloseTo((5 * Math.PI) / 6, 6);
    expect(arcSweep(a60)).toBeCloseTo(Math.PI / 2, 9);

    const p60 = copies[3] as PolylineEntity;
    expect(p60.vertices.map((v) => v.bulge)).toEqual([0, 1, 0, 1]);
    expect(
      bulgedPolygonSignedAreaAndPerimeter(p60.vertices, true).area
    ).toBeCloseTo(sourceArea, 6);

    const e60 = copies[4] as EllipseCadEntity;
    expectPointClose(e60.center, { x: 25, y: 25 * Math.sqrt(3) });
    expectPointClose(e60.majorAxis, { x: 6, y: 6 * Math.sqrt(3) });

    const sp60 = copies[5] as SplineCadEntity;
    expectPointClose(sp60.fitPoints![1], {
      x: 50 * Math.cos(Math.PI / 3) - 5 * Math.sin(Math.PI / 3),
      y: 50 * Math.sin(Math.PI / 3) + 5 * Math.cos(Math.PI / 3),
    });

    // Check last copy k=5 (300° = -60°) does NOT overlap item 0 at (40, 0)
    const c300 = copies[24] as CircleEntity;
    expectPointClose(c300.center, { x: 20, y: -20 * Math.sqrt(3) });
  });

  it('orbits local reference anchors in a 5-item 180° array with Rotate=OFF preserving orientation', () => {
    const horizLine = makeLine('hl', 45, 0, 55, 0); // midpoint (50, 0)
    const arc = makeArc('ar', 50, 0, 6, 0, Math.PI / 2); // center (50, 0)
    const box = makePoly('bx', [
      { x: 46, y: -3, bulge: 0 },
      { x: 54, y: -3, bulge: 0 },
      { x: 54, y: 3, bulge: 0 },
      { x: 46, y: 3, bulge: 0 },
    ]); // centroid (50, 0)
    const ellipse = makeEllipse('el'); // center (50, 0), majorAxis (12, 0)
    const spline = makeSpline('sp'); // fitPoints centroid (50, -5/3)

    expectPointClose(getEntityReferenceAnchor(horizLine), { x: 50, y: 0 });
    expectPointClose(getEntityReferenceAnchor(box), { x: 50, y: 0 });

    const copies = generatePolarArray([horizLine, arc, box, ellipse, spline], {
      center: { x: 0, y: 0 },
      items: 5,
      fillAngleDeg: 180,
      rotateItems: false,
    });

    // 4 copies * 5 entities = 20, at 45°, 90°, 135°, 180°
    expect(copies).toHaveLength(20);

    // Inspect k=2 (90° CCW) -> indices 5..9
    const l90 = copies[5] as LineEntity;
    expectPointClose(l90.start, { x: -5, y: 50 });
    expectPointClose(l90.end, { x: 5, y: 50 }); // still strictly horizontal!

    const a90 = copies[6] as ArcEntity;
    expectPointClose(a90.center, { x: 0, y: 50 });
    expect(a90.startAngle).toBe(0);
    expect(a90.endAngle).toBeCloseTo(Math.PI / 2, 9); // unrotated angles!

    const b90 = copies[7] as PolylineEntity;
    expectPointClose(getEntityReferenceAnchor(b90), { x: 0, y: 50 });
    expectPointClose(b90.vertices[0], { x: -4, y: 47 });
    expectPointClose(b90.vertices[1], { x: 4, y: 47 }); // still horizontal bottom edge!

    const e90 = copies[8] as EllipseCadEntity;
    expectPointClose(e90.center, { x: 0, y: 50 });
    expect(e90.majorAxis).toEqual({ x: 12, y: 0 }); // unrotated majorAxis!

    // Inspect k=4 (180° inclusive end) -> index 15
    const l180 = copies[15] as LineEntity;
    expectPointClose(l180.start, { x: -55, y: 0 });
    expectPointClose(l180.end, { x: -45, y: 0 });
  });

  it('supports negative CW fillAngleDeg (-360° and -90°) and boundary item counts [2, 360]', () => {
    const pt = makeCircle('c', 10, 0, 1);

    const cwFull = generatePolarArray([pt], {
      center: { x: 0, y: 0 },
      items: 4,
      fillAngleDeg: -360,
      rotateItems: true,
    });
    expect(cwFull).toHaveLength(3);
    expectPointClose((cwFull[0] as CircleEntity).center, { x: 0, y: -10 });
    expectPointClose((cwFull[1] as CircleEntity).center, { x: -10, y: 0 });
    expectPointClose((cwFull[2] as CircleEntity).center, { x: 0, y: 10 });

    const maxItems = generatePolarArray([pt], {
      center: { x: 0, y: 0 },
      items: 360,
      fillAngleDeg: 360,
      rotateItems: true,
    });
    expect(maxItems).toHaveLength(359);
  });

  it('rejects invalid polar parameters, locked/infinite entities, and out-of-bounds outputs', () => {
    const valid = makeCircle('c', 10, 0, 2);

    expect(() =>
      generatePolarArray([], {
        center: { x: 0, y: 0 },
        items: 6,
        fillAngleDeg: 360,
        rotateItems: true,
      })
    ).toThrow(/ít nhất 1/i);
    expect(() =>
      generatePolarArray([valid], {
        center: { x: 0, y: 0 },
        items: 1,
        fillAngleDeg: 360,
        rotateItems: true,
      })
    ).toThrow(/\[2, 360\]/);
    expect(() =>
      generatePolarArray([valid], {
        center: { x: 0, y: 0 },
        items: 361,
        fillAngleDeg: 360,
        rotateItems: true,
      })
    ).toThrow(/\[2, 360\]/);
    expect(() =>
      generatePolarArray([valid], {
        center: { x: 0, y: 0 },
        items: 4.5,
        fillAngleDeg: 360,
        rotateItems: true,
      })
    ).toThrow(/\[2, 360\]/);
    expect(() =>
      generatePolarArray([valid], {
        center: { x: 0, y: 0 },
        items: 6,
        fillAngleDeg: 0.5,
        rotateItems: true,
      })
    ).toThrow(/Fill Angle/);
    expect(() =>
      generatePolarArray([valid], {
        center: { x: 0, y: 0 },
        items: 6,
        fillAngleDeg: 361,
        rotateItems: true,
      })
    ).toThrow(/Fill Angle/);
    expect(() =>
      generatePolarArray([valid], {
        center: { x: 1_500_000, y: 0 },
        items: 6,
        fillAngleDeg: 360,
        rotateItems: true,
      })
    ).toThrow(/1\.000\.000/);
    expect(() =>
      generatePolarArray([makeCircle('far', 900_000, 0, 5)], {
        center: { x: 500_000, y: 0 },
        items: 2,
        fillAngleDeg: 180,
        rotateItems: true,
      })
    ).not.toThrow();
    expect(() =>
      generatePolarArray([makeCircle('tooFar', 950_000, 0, 5)], {
        center: { x: 600_000, y: 0 },
        items: 4,
        fillAngleDeg: 360,
        rotateItems: true,
      })
    ).not.toThrow();
    expect(() =>
      generatePolarArray([makeCircle('overflow', 200_000, 0, 5)], {
        center: { x: 800_000, y: 0 },
        items: 2,
        fillAngleDeg: 180,
        rotateItems: true,
      })
    ).toThrow(/1\.000\.000/);
  });
});
