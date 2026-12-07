import { describe, expect, it } from 'vitest';
import type {
  ArcEntity,
  CircleEntity,
  LineEntity,
  Point2D,
  PolylineEntity,
} from '../../../lib/dxf-editor/types';
import type { AnyCadEntity, CncIntent, RayCadEntity } from '../cadEntities';
import { createCubicSpline, createNormalizedEllipse } from '../ellipseSplineGeometry';
import {
  clipInfiniteGuideToViewport,
  createOffsetXLine,
  createRay,
  createXLine,
  intersectInfiniteGuideWithEntity,
  partitionCncCutInventory,
  perpendicularFootOnGuide,
  pointToInfiniteGuide,
  trimInfiniteGuide,
} from '../xlineRayGeometry';

const style = {
  layer: 'CONSTRUCT',
  color: '#38bdf8',
  lineType: 'Dashed',
  lineWeight: '0.13',
};

const cutStyle = {
  layer: 'CUT',
  color: '#a4e7c2',
  visible: true,
  locked: false,
};

const makeLine = (id: string, x1: number, y1: number, x2: number, y2: number): LineEntity => ({
  id,
  type: 'LINE',
  start: { x: x1, y: y1 },
  end: { x: x2, y: y2 },
  ...cutStyle,
});

const makeCircle = (id: string, cx: number, cy: number, radius: number): CircleEntity => ({
  id,
  type: 'CIRCLE',
  center: { x: cx, y: cy },
  radius,
  ...cutStyle,
});

const makeArc = (
  id: string,
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number
): ArcEntity => ({
  id,
  type: 'ARC',
  center: { x: cx, y: cy },
  radius,
  startAngle,
  endAngle,
  ...cutStyle,
});

const dist = (a: Point2D, b: Point2D) => Math.hypot(a.x - b.x, a.y - b.y);

describe('F-XLINE-RAY-CONSTRUCT: Creation (XLINE, Offset XLINE, RAY)', () => {
  it('creates Hor, Ver, Ang, and TwoPoint XLINEs with unit direction and non-cut cncIntent', () => {
    const hor = createXLine({ id: 'xl-h', origin: { x: 10, y: 20 }, mode: 'hor', ...style });
    expect(hor.type).toBe('XLINE');
    expect(hor.cncIntent).toBe('non-cut');
    expect(hor.direction).toEqual({ x: 1, y: 0 });

    const ver = createXLine({ origin: { x: 10, y: 20 }, mode: 'ver', ...style });
    expect(ver.direction).toEqual({ x: 0, y: 1 });
    expect(ver.cncIntent).toBe('non-cut');

    const ang = createXLine({ origin: { x: 0, y: 0 }, mode: 'ang', angleDeg: 60, ...style });
    expect(ang.direction.x).toBeCloseTo(0.5, 12);
    expect(ang.direction.y).toBeCloseTo(Math.sqrt(3) / 2, 12);
    expect(Math.hypot(ang.direction.x, ang.direction.y)).toBeCloseTo(1, 12);

    const twoPt = createXLine({
      origin: { x: 1, y: 2 },
      mode: 'twoPoint',
      secondPoint: { x: 4, y: 6 },
      ...style,
    });
    expect(twoPt.direction.x).toBeCloseTo(0.6, 12);
    expect(twoPt.direction.y).toBeCloseTo(0.8, 12);
  });

  it('creates Offset XLINEs from LINE, XLINE, and RAY toward the chosen side', () => {
    const baseLine = makeLine('L1', 0, 0, 100, 0);
    const up = createOffsetXLine(baseLine, 15, { x: 50, y: 20 }, style);
    expect(up.type).toBe('XLINE');
    expect(up.cncIntent).toBe('non-cut');
    expect(up.direction).toEqual({ x: 1, y: 0 });
    expect(up.origin.y).toBeCloseTo(15, 10);

    const down = createOffsetXLine(baseLine, 15, { x: 50, y: -5 }, style);
    expect(down.origin.y).toBeCloseTo(-15, 10);

    const diagXline = createXLine({ origin: { x: 0, y: 0 }, mode: 'ang', angleDeg: 45, ...style });
    const shifted = createOffsetXLine(diagXline, Math.SQRT2 * 10, { x: -10, y: 10 }, style);
    expect(shifted.origin.x).toBeCloseTo(-10, 9);
    expect(shifted.origin.y).toBeCloseTo(10, 9);

    const ray = createRay({ origin: { x: 5, y: 0 }, angleDeg: 90, ...style });
    const rightOfRay = createOffsetXLine(ray, 12, { x: 20, y: 10 }, style);
    expect(rightOfRay.origin.x).toBeCloseTo(17, 9);
    expect(rightOfRay.direction).toEqual({ x: 0, y: 1 });
  });

  it('creates RAYs from secondPoint or angleDeg and rejects degenerate/out-of-bounds inputs', () => {
    const r1 = createRay({
      id: 'ray-1',
      origin: { x: 5, y: 5 },
      secondPoint: { x: 5, y: 25 },
      ...style,
    });
    expect(r1.type).toBe('RAY');
    expect(r1.cncIntent).toBe('non-cut');
    expect(r1.direction).toEqual({ x: 0, y: 1 });

    const r2 = createRay({ origin: { x: 0, y: 0 }, angleDeg: 180, ...style });
    expect(r2.direction).toEqual({ x: -1, y: 0 });

    // Validation guards
    expect(() =>
      createXLine({ origin: { x: 0, y: 0 }, mode: 'twoPoint', secondPoint: { x: 0, y: 0 }, ...style })
    ).toThrow();
    expect(() => createXLine({ origin: { x: 2e6, y: 0 }, mode: 'hor', ...style })).toThrow();
    expect(() => createRay({ origin: { x: 0, y: 0 }, ...style })).toThrow();
    expect(() =>
      createOffsetXLine(makeLine('L', 0, 0, 50, 0), 10, { x: 25, y: 0 }, style)
    ).toThrow();
    expect(() =>
      createOffsetXLine(makeLine('L', 0, 0, 50, 0), 0, { x: 25, y: 10 }, style)
    ).toThrow();
  });
});

describe('F-XLINE-RAY-CONSTRUCT: Viewport Clipping & OSNAP Projection', () => {
  const viewport = { minX: 0, minY: 0, maxX: 100, maxY: 80 };

  it('clips XLINE and RAY accurately against viewport bounds via Liang-Barsky', () => {
    const horXl = createXLine({ origin: { x: 500, y: 30 }, mode: 'hor', ...style });
    expect(clipInfiniteGuideToViewport(horXl, viewport)).toEqual([
      { x: 0, y: 30 },
      { x: 100, y: 30 },
    ]);

    const outsideXl = createXLine({ origin: { x: 0, y: 95 }, mode: 'hor', ...style });
    expect(clipInfiniteGuideToViewport(outsideXl, viewport)).toBeNull();

    const diagXl = createXLine({ origin: { x: 0, y: 0 }, mode: 'ang', angleDeg: 45, ...style });
    const clippedDiag = clipInfiniteGuideToViewport(diagXl, viewport);
    expect(clippedDiag).not.toBeNull();
    expect(clippedDiag![0].x).toBeCloseTo(0, 9);
    expect(clippedDiag![0].y).toBeCloseTo(0, 9);
    expect(clippedDiag![1].x).toBeCloseTo(80, 9);
    expect(clippedDiag![1].y).toBeCloseTo(80, 9);

    // RAY starting inside viewport clips from origin to exit edge.
    const innerRay = createRay({ origin: { x: 40, y: 20 }, angleDeg: 0, ...style });
    expect(clipInfiniteGuideToViewport(innerRay, viewport)).toEqual([
      { x: 40, y: 20 },
      { x: 100, y: 20 },
    ]);

    // RAY starting outside pointing into viewport clips across entry..exit.
    const enteringRay = createRay({ origin: { x: -50, y: 50 }, angleDeg: 0, ...style });
    expect(clipInfiniteGuideToViewport(enteringRay, viewport)).toEqual([
      { x: 0, y: 50 },
      { x: 100, y: 50 },
    ]);

    // RAY starting outside pointing away returns null.
    const awayRay = createRay({ origin: { x: 120, y: 50 }, angleDeg: 0, ...style });
    expect(clipInfiniteGuideToViewport(awayRay, viewport)).toBeNull();
  });

  it('computes exact NEA/PER projection for XLINE and clamps behind-origin queries on RAY', () => {
    const xl = createXLine({ origin: { x: 10, y: 10 }, mode: 'hor', ...style });
    const pNeg = pointToInfiniteGuide({ x: -30, y: 25 }, xl);
    expect(pNeg.point).toEqual({ x: -30, y: 10 });
    expect(pNeg.distance).toBeCloseTo(15, 9);
    expect(pNeg.paramT).toBeCloseTo(-40, 9);
    expect(perpendicularFootOnGuide({ x: -30, y: 25 }, xl)).toEqual({ x: -30, y: 10 });

    const ray = createRay({ origin: { x: 10, y: 10 }, angleDeg: 0, ...style });
    const pForward = pointToInfiniteGuide({ x: 35, y: 20 }, ray);
    expect(pForward.point).toEqual({ x: 35, y: 10 });
    expect(pForward.distance).toBeCloseTo(10, 9);
    expect(pForward.paramT).toBeCloseTo(25, 9);
    expect(perpendicularFootOnGuide({ x: 35, y: 20 }, ray)).toEqual({ x: 35, y: 10 });

    // Behind origin: NEA clamps to origin (paramT = 0), PER returns null.
    const pBehind = pointToInfiniteGuide({ x: 4, y: 18 }, ray);
    expect(pBehind.point).toEqual({ x: 10, y: 10 });
    expect(pBehind.paramT).toBe(0);
    expect(pBehind.distance).toBeCloseTo(10, 9);
    expect(perpendicularFootOnGuide({ x: 4, y: 18 }, ray)).toBeNull();
  });
});

describe('F-XLINE-RAY-CONSTRUCT: Intersections across all CAD entity types', () => {
  it('intersects XLINE and RAY with LINE, XLINE, RAY, CIRCLE, ARC, bulged POLYLINE, ELLIPSE, and SPLINE', () => {
    const xAxis = createXLine({ id: 'xl-x', origin: { x: 0, y: 0 }, mode: 'hor', ...style });
    const posRay = createRay({ id: 'ray-x', origin: { x: 0, y: 0 }, angleDeg: 0, ...style });

    // LINE
    const vLine = makeLine('L1', 25, -10, 25, 10);
    expect(intersectInfiniteGuideWithEntity(xAxis, vLine)).toEqual([{ x: 25, y: 0 }]);

    // XLINE & RAY
    const vXline = createXLine({ id: 'xl-v', origin: { x: -15, y: 99 }, mode: 'ver', ...style });
    expect(intersectInfiniteGuideWithEntity(xAxis, vXline)).toEqual([{ x: -15, y: 0 }]);
    expect(intersectInfiniteGuideWithEntity(posRay, vXline)).toEqual([]); // behind ray origin!

    // CIRCLE centered at (0, 0), R = 20 -> XLINE hits (-20,0) and (+20,0); posRay hits only (+20,0).
    const circle = makeCircle('C1', 0, 0, 20);
    const circleHitsXl = intersectInfiniteGuideWithEntity(xAxis, circle);
    expect(circleHitsXl).toHaveLength(2);
    expect(circleHitsXl[0].x).toBeCloseTo(-20, 9);
    expect(circleHitsXl[1].x).toBeCloseTo(20, 9);
    const circleHitsRay = intersectInfiniteGuideWithEntity(posRay, circle);
    expect(circleHitsRay).toHaveLength(1);
    expect(circleHitsRay[0].x).toBeCloseTo(20, 9);

    // ARC spanning [-π/4, π/4] at center (0, 0), R = 15 -> only hits (+15, 0)
    const arc = makeArc('A1', 0, 0, 15, (7 * Math.PI) / 4, Math.PI / 4);
    const arcHits = intersectInfiniteGuideWithEntity(xAxis, arc);
    expect(arcHits).toHaveLength(1);
    expect(arcHits[0].x).toBeCloseTo(15, 9);

    // Bulged POLYLINE (oblong slot centered at (30, 0), straight top/bottom, bulge=1 semicircular caps R=5)
    const slot: PolylineEntity = {
      id: 'SLOT1',
      type: 'POLYLINE',
      closed: true,
      vertices: [
        { x: 20, y: -5, bulge: 0 },
        { x: 40, y: -5, bulge: 1 }, // right cap center (40,0), R=5 -> hits (45,0)
        { x: 40, y: 5, bulge: 0 },
        { x: 20, y: 5, bulge: 1 }, // left cap center (20,0), R=5 -> hits (15,0)
      ],
      ...cutStyle,
    };
    const slotHits = intersectInfiniteGuideWithEntity(xAxis, slot);
    expect(slotHits).toHaveLength(2);
    expect(slotHits[0].x).toBeCloseTo(15, 8);
    expect(slotHits[1].x).toBeCloseTo(45, 8);

    // ELLIPSE
    const ellipse = createNormalizedEllipse({
      id: 'EL1',
      center: { x: 50, y: 0 },
      axis1EndpointOrLen: 10,
      axis2Len: 20,
      ...cutStyle,
    });
    const elHits = intersectInfiniteGuideWithEntity(xAxis, ellipse);
    expect(elHits).toHaveLength(2);
    expect(elHits[0].x).toBeCloseTo(40, 8);
    expect(elHits[1].x).toBeCloseTo(60, 8);

    // SPLINE crossing y = 0 at x = 20
    const spline = createCubicSpline({
      id: 'SPL1',
      points: [
        { x: 10, y: -10 },
        { x: 20, y: 0 },
        { x: 30, y: 10 },
      ],
      method: 'fit',
      closed: false,
      ...cutStyle,
    });
    const splHits = intersectInfiniteGuideWithEntity(xAxis, spline);
    expect(splHits).toHaveLength(1);
    expect(splHits[0].x).toBeCloseTo(20, 6);
    expect(splHits[0].y).toBeCloseTo(0, 6);
  });
});

describe('F-XLINE-RAY-CONSTRUCT: Trim Promotion Lifecycle (XLINE -> RAY -> LINE)', () => {
  it('promotes XLINE to single RAY when trimming either infinite tail', () => {
    const xl = createXLine({ id: 'xl-1', origin: { x: 0, y: 10 }, mode: 'hor', ...style });
    const cutLine = makeLine('B1', 20, 0, 20, 30);

    // Trim left (-∞) tail at pick (5, 10) -> keeps RAY starting at (20, 10) pointing +X.
    const leftTrim = trimInfiniteGuide(xl, [cutLine], { x: 5, y: 10 });
    expect(leftTrim.result).toHaveLength(1);
    const rayPos = leftTrim.result[0] as RayCadEntity;
    expect(rayPos.type).toBe('RAY');
    expect(rayPos.cncIntent).toBe('non-cut');
    expect(rayPos.origin).toEqual({ x: 20, y: 10 });
    expect(rayPos.direction).toEqual({ x: 1, y: 0 });

    // Trim right (+∞) tail at pick (40, 10) -> keeps RAY starting at (20, 10) pointing -X.
    const rightTrim = trimInfiniteGuide(xl, [cutLine], { x: 40, y: 10 });
    expect(rightTrim.result).toHaveLength(1);
    const rayNeg = rightTrim.result[0] as RayCadEntity;
    expect(rayNeg.type).toBe('RAY');
    expect(rayNeg.cncIntent).toBe('non-cut');
    expect(rayNeg.origin).toEqual({ x: 20, y: 10 });
    expect(rayNeg.direction).toEqual({ x: -1, y: 0 });
  });

  it('splits XLINE into 2 opposite RAYs when trimming the finite middle span between 2 cuts', () => {
    const xl = createXLine({ id: 'xl-mid', origin: { x: 0, y: 0 }, mode: 'hor', ...style });
    const b1 = makeLine('B1', 10, -20, 10, 20);
    const b2 = makeLine('B2', 50, -20, 50, 20);

    const trimmed = trimInfiniteGuide(xl, [b1, b2], { x: 30, y: 0 });
    expect(trimmed.result).toHaveLength(2);

    const [rLeft, rRight] = trimmed.result as [RayCadEntity, RayCadEntity];
    expect(rLeft.type).toBe('RAY');
    expect(rRight.type).toBe('RAY');
    expect(rLeft.cncIntent).toBe('non-cut');
    expect(rRight.cncIntent).toBe('non-cut');
    expect(rLeft.id).not.toBe(rRight.id);

    expect(rLeft.origin).toEqual({ x: 10, y: 0 });
    expect(rLeft.direction).toEqual({ x: -1, y: 0 });
    expect(rRight.origin).toEqual({ x: 50, y: 0 });
    expect(rRight.direction).toEqual({ x: 1, y: 0 });
  });

  it('promotes RAY to finite CNC-eligible LINE when trimming its infinite tail, and shifts origin when trimming finite end', () => {
    const ray = createRay({ id: 'ray-1', origin: { x: 10, y: 0 }, angleDeg: 0, ...style });
    const b1 = makeLine('B1', 60, -20, 60, 20);

    // Trim infinite tail at (85, 0) -> finite LINE [(10,0), (60,0)] with cncIntent 'cut'!
    const toLine = trimInfiniteGuide(ray, [b1], { x: 85, y: 0 });
    expect(toLine.result).toHaveLength(1);
    const line = toLine.result[0];
    expect(line.type).toBe('LINE');
    if (line.type === 'LINE') {
      expect(line.start).toEqual({ x: 10, y: 0 });
      expect(line.end).toEqual({ x: 60, y: 0 });
      expect(line.cncIntent).toBe('cut');
    }

    // Trim finite origin end at (25, 0) -> RAY with origin shifted to (60, 0).
    const shifted = trimInfiniteGuide(ray, [b1], { x: 25, y: 0 });
    expect(shifted.result).toHaveLength(1);
    const newRay = shifted.result[0] as RayCadEntity;
    expect(newRay.type).toBe('RAY');
    expect(newRay.cncIntent).toBe('non-cut');
    expect(newRay.origin).toEqual({ x: 60, y: 0 });
    expect(newRay.direction).toEqual({ x: 1, y: 0 });

    // Trim interior span of RAY between 2 cuts -> promoted LINE [10, 40] + tail RAY [70, +∞).
    const bMid1 = makeLine('BM1', 40, -10, 40, 10);
    const bMid2 = makeLine('BM2', 70, -10, 70, 10);
    const splitRay = trimInfiniteGuide(ray, [bMid1, bMid2], { x: 55, y: 0 });
    expect(splitRay.result).toHaveLength(2);
    expect(splitRay.result[0].type).toBe('LINE');
    expect(splitRay.result[1].type).toBe('RAY');
    if (splitRay.result[0].type === 'LINE' && splitRay.result[1].type === 'RAY') {
      expect(splitRay.result[0].start).toEqual({ x: 10, y: 0 });
      expect(splitRay.result[0].end).toEqual({ x: 40, y: 0 });
      expect(splitRay.result[0].cncIntent).toBe('cut');
      expect(splitRay.result[1].origin).toEqual({ x: 70, y: 0 });
      expect(splitRay.result[1].cncIntent).toBe('non-cut');
    }
  });

  it('completes the full XLINE -> RAY -> LINE CNC promotion chain and validates error guards', () => {
    const xl = createXLine({ id: 'chain', origin: { x: 0, y: 0 }, mode: 'hor', ...style });
    const leftWall = makeLine('W1', 0, -30, 0, 30);
    const rightWall = makeLine('W2', 50, -30, 50, 30);

    // Stage 0: XLINE is non-cut
    expect(partitionCncCutInventory([xl]).cutReadyCount).toBe(0);
    expect(partitionCncCutInventory([xl]).nonCutCount).toBe(1);

    // Stage 1: Trim left tail -> RAY (still non-cut)
    const stage1 = trimInfiniteGuide(xl, [leftWall, rightWall], { x: -15, y: 0 });
    expect(stage1.result).toHaveLength(1);
    const promotedRay = stage1.result[0] as RayCadEntity;
    expect(promotedRay.type).toBe('RAY');
    expect(partitionCncCutInventory([promotedRay]).cutReadyCount).toBe(0);
    expect(partitionCncCutInventory([promotedRay]).nonCutCount).toBe(1);

    // Stage 2: Trim right tail of RAY -> finite LINE (now CNC cut-ready!)
    const stage2 = trimInfiniteGuide(promotedRay, [leftWall, rightWall], { x: 75, y: 0 });
    expect(stage2.result).toHaveLength(1);
    const promotedLine = stage2.result[0];
    expect(promotedLine.type).toBe('LINE');
    if (promotedLine.type === 'LINE') {
      expect(dist(promotedLine.start, { x: 0, y: 0 })).toBeLessThan(1e-9);
      expect(dist(promotedLine.end, { x: 50, y: 0 })).toBeLessThan(1e-9);
    }
    const finalInv = partitionCncCutInventory([promotedLine]);
    expect(finalInv.cutReadyCount).toBe(1);
    expect(finalInv.nonCutCount).toBe(0);

    // Error guards
    const lockedXl = createXLine({ origin: { x: 0, y: 0 }, mode: 'hor', locked: true, ...style });
    expect(() => trimInfiniteGuide(lockedXl, [leftWall], { x: -10, y: 0 })).toThrow();
    expect(() => trimInfiniteGuide(xl, [], { x: -10, y: 0 })).toThrow();
    expect(() => trimInfiniteGuide(xl, [leftWall], { x: -10, y: 20 })).toThrow(); // too far
    expect(() => trimInfiniteGuide(xl, [leftWall], { x: 0, y: 0 })).toThrow(); // right on cut
  });
});

describe('F-XLINE-RAY-CONSTRUCT: partitionCncCutInventory', () => {
  it('excludes XLINE, RAY, and non-cut entities from CNC cut contours while separating etch entities', () => {
    const cutLine = makeLine('L-cut', 0, 0, 50, 0);
    const cutCircle = makeCircle('C-cut', 25, 25, 10);
    const cutEllipse = createNormalizedEllipse({
      id: 'EL-cut',
      center: { x: 0, y: 0 },
      axis1EndpointOrLen: 20,
      axis2Len: 10,
      ...cutStyle,
    });
    const cutSpline = createCubicSpline({
      id: 'SPL-cut',
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 10 },
        { x: 20, y: 0 },
      ],
      method: 'fit',
      closed: false,
      ...cutStyle,
    });
    const xline = createXLine({ id: 'XL-1', origin: { x: 0, y: 0 }, mode: 'hor', ...style });
    // Even if someone tampers with cncIntent on a RAY, infinite guides must ALWAYS be non-cut.
    const tamperedRay: RayCadEntity = {
      ...createRay({ id: 'RAY-1', origin: { x: 0, y: 0 }, angleDeg: 45, ...style }),
      cncIntent: 'cut',
    };
    const etchLine: AnyCadEntity = {
      ...makeLine('L-etch', 0, 5, 20, 5),
      cncIntent: 'etch',
    } as AnyCadEntity;
    const auxNonCutLine = makeLine('L-aux-noncut', 0, 10, 20, 10);
    const auxMap = new Map<string, CncIntent>([['L-aux-noncut', 'non-cut']]);

    const inv = partitionCncCutInventory(
      [cutLine, cutCircle, cutEllipse, cutSpline, xline, tamperedRay, etchLine, auxNonCutLine],
      auxMap
    );

    expect(inv.cutReadyCount).toBe(4);
    expect(inv.nonCutCount).toBe(3);
    expect(inv.etchCount).toBe(1);
    expect(inv.cutEntities.map((e) => e.id)).toEqual(['L-cut', 'C-cut', 'EL-cut', 'SPL-cut']);
    expect(inv.nonCutEntities.map((e) => e.id)).toEqual(['XL-1', 'RAY-1', 'L-aux-noncut']);
    expect(inv.etchEntities.map((e) => e.id)).toEqual(['L-etch']);
  });
});
