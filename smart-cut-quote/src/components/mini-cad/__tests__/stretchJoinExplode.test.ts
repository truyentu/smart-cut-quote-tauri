import { describe, expect, it } from 'vitest';
import type {
  ArcEntity,
  CADEntity,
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
import type { StyledEntity } from '../layerDocument';
import {
  explodePolyline,
  joinEntities,
  peditPolylineCloseOpen,
  stretchEntitiesByCrossing,
} from '../stretchJoinExplode';

const baseMeta = { layer: '0', color: '#ffffff', visible: true, locked: false };

const makeLine = (
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  extra: Partial<LineEntity> & { lineType?: string; lineWeight?: string } = {}
): LineEntity =>
  ({
    id,
    type: 'LINE',
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    ...baseMeta,
    ...extra,
  }) as LineEntity;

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
  extra: Partial<PolylineEntity> & { lineType?: string; lineWeight?: string } = {}
): PolylineEntity =>
  ({
    id,
    type: 'POLYLINE',
    vertices,
    closed,
    ...baseMeta,
    ...extra,
  }) as PolylineEntity;

const dist = (a: Point2D, b: Point2D) => Math.hypot(b.x - a.x, b.y - a.y);

describe('F-STRETCH-CROSSING: stretchEntitiesByCrossing', () => {
  it('stretches crossed polyline right vertices and rigidly moves enclosed circle (+25, 0) while ignoring rim-only circle and locked/hidden entities', () => {
    const bracket = makePoly('bracket', [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 60 },
      { x: 0, y: 60 },
    ]);
    const holeInside = makeCircle('hole-in', 85, 30, 8);
    // Rim crosses box [70..120], but center (55, 30) is OUTSIDE -> must remain untouched!
    const holeRimOnly = makeCircle('hole-rim', 55, 30, 20);
    const lockedLine = makeLine('locked', 75, 10, 95, 10, { locked: true });
    const hiddenLine = makeLine('hidden', 75, 20, 95, 20, { visible: false });
    const crossedLine = makeLine('crossed-line', 20, 30, 90, 30);

    const res = stretchEntitiesByCrossing(
      [bracket, holeInside, holeRimOnly, lockedLine, hiddenLine, crossedLine],
      { min: { x: 70, y: -10 }, max: { x: 120, y: 70 } },
      { x: 25, y: 0 }
    );

    expect(res.noOp).toBe(false);
    expect(res.stretchedIds).toEqual(['bracket', 'crossed-line']);
    expect(res.movedIds).toEqual(['hole-in']);
    expect(res.skippedIds).toEqual(['hole-rim', 'locked', 'hidden']);

    const nextBracket = res.entities[0] as PolylineEntity;
    expect(nextBracket.vertices).toEqual([
      { x: 0, y: 0 },
      { x: 125, y: 0 },
      { x: 125, y: 60 },
      { x: 0, y: 60 },
    ]);
    // Input not mutated
    expect(bracket.vertices[1]).toEqual({ x: 100, y: 0 });

    const nextHoleIn = res.entities[1] as CircleEntity;
    expect(nextHoleIn.center).toEqual({ x: 110, y: 30 });
    expect(nextHoleIn.radius).toBe(8);

    const nextHoleRim = res.entities[2] as CircleEntity;
    expect(nextHoleRim.center).toEqual({ x: 55, y: 30 });

    const nextCrossedLine = res.entities[5] as LineEntity;
    expect(nextCrossedLine.start).toEqual({ x: 20, y: 30 });
    expect(nextCrossedLine.end).toEqual({ x: 115, y: 30 });
  });

  it('preserves bulge on unstretched spans and keeps chord-proportional bulge on stretched bulged spans', () => {
    const b90 = arcToBulge(Math.PI / 2);
    const poly = makePoly(
      'bulged',
      [
        { x: 0, y: 0, bulge: b90 }, // both outside -> unstretched span
        { x: 20, y: 0 },
        { x: 80, y: 0, bulge: 1 }, // start outside, end inside -> stretched bulged span
        { x: 100, y: 0 },
      ],
      false
    );

    const res = stretchEntitiesByCrossing(
      [poly],
      { min: { x: 90, y: -10 }, max: { x: 120, y: 10 } },
      { x: 20, y: 0 }
    );

    const next = res.entities[0] as PolylineEntity;
    expect(next.vertices[0].bulge).toBeCloseTo(b90, 9);
    expect(next.vertices[2].bulge).toBeCloseTo(1, 9);
    expect(next.vertices[3]).toEqual({ x: 120, y: 0 });
    // Stretched semicircle chord went from 20 to 40 => radius doubled from 10 to 20
    const arc = bulgeToArc(next.vertices[2], next.vertices[3], next.vertices[2].bulge)!;
    expect(arc.radius).toBeCloseTo(20, 6);
  });

  it('recomputes 3-point ARC on partial crossing and translates rigidly when both endpoints are enclosed', () => {
    const arc = makeArc('a1', 0, 0, 10, 0, Math.PI / 2); // start (10,0), mid (7.071, 7.071), end (0,10)
    const origMid = arcPoint(arc, Math.PI / 4);

    // Partial: only end (0,10) inside box
    const partial = stretchEntitiesByCrossing(
      [arc],
      { min: { x: -5, y: 8 }, max: { x: 5, y: 15 } },
      { x: 0, y: 5 }
    );
    expect(partial.stretchedIds).toEqual(['a1']);
    const nextArc = partial.entities[0] as ArcEntity;
    // New arc passes through fixed start (10,0), fixed mid (7.071, 7.071), and moved end (0,15)
    expect(dist(nextArc.center, { x: 10, y: 0 })).toBeCloseTo(nextArc.radius, 5);
    expect(dist(nextArc.center, origMid)).toBeCloseTo(nextArc.radius, 5);
    expect(dist(nextArc.center, { x: 0, y: 15 })).toBeCloseTo(nextArc.radius, 5);

    // Enclosed: both endpoints inside box
    const full = stretchEntitiesByCrossing(
      [arc],
      { min: { x: -1, y: -1 }, max: { x: 12, y: 12 } },
      { x: 10, y: -5 }
    );
    expect(full.movedIds).toEqual(['a1']);
    const movedArc = full.entities[0] as ArcEntity;
    expect(movedArc.center).toEqual({ x: 10, y: -5 });
    expect(movedArc.radius).toBe(10);
  });

  it('aborts entire batch atomically on segment collapse (<=1e-7 mm), collinear ARC, or coord overflow', () => {
    const safeLine = makeLine('safe', 0, 50, 100, 50);
    const collapseLine = makeLine('collapse', 0, 0, 50, 0);

    // Stretching end (50,0) by (-50, 0) collapses collapseLine to 0 mm
    expect(() =>
      stretchEntitiesByCrossing(
        [safeLine, collapseLine],
        { min: { x: 40, y: -10 }, max: { x: 60, y: 60 } },
        { x: -50, y: 0 }
      )
    ).toThrow(/suy biến/i);

    // Collinear arc stretch: start (10,0), mid (0,10), end (-10,0) -> move end to (-10, 20) collinear with (10,0) & (0,10)
    const semi = makeArc('semi', 0, 0, 10, 0, Math.PI);
    expect(() =>
      stretchEntitiesByCrossing(
        [semi],
        { min: { x: -12, y: -2 }, max: { x: -8, y: 2 } },
        { x: 0, y: 20 }
      )
    ).toThrow(/thẳng hàng|suy biến/i);

    // Coordinate limit overflow
    expect(() =>
      stretchEntitiesByCrossing(
        [makeLine('far', 999990, 0, 999995, 0)],
        { min: { x: 999992, y: -5 }, max: { x: 1000000, y: 5 } },
        { x: 50, y: 0 }
      )
    ).toThrow(/1\.000\.000 mm/);
  });

  it('respects custom isEditable predicate and returns noOp on zero delta', () => {
    const l1 = makeLine('l1', 0, 0, 50, 0, { layer: 'XREF|WALL' });
    const l2 = makeLine('l2', 0, 10, 50, 10, { layer: '0' });

    const res = stretchEntitiesByCrossing(
      [l1, l2],
      { min: { x: 40, y: -5 }, max: { x: 60, y: 20 } },
      { x: 10, y: 0 },
      (e) => !e.layer.includes('|')
    );
    expect(res.skippedIds).toEqual(['l1']);
    expect(res.stretchedIds).toEqual(['l2']);

    const zero = stretchEntitiesByCrossing(
      [l2],
      { min: { x: 40, y: -5 }, max: { x: 60, y: 20 } },
      { x: 0, y: 0 }
    );
    expect(zero.noOp).toBe(true);
  });
});

describe('F-POLYLINE-JOIN-EXPLODE: joinEntities, peditPolylineCloseOpen & explodePolyline', () => {
  it('merges 2+ collinear unlocked LINEs (touching, overlapping, or across a collinear gap) into 1 LINE', () => {
    const l1 = makeLine('l1', 0, 0, 30, 0, { layer: 'CUT', color: '#ff0000' });
    const l2 = makeLine('l2', 50, 0, 80, 0, { layer: 'CUT' });
    const l3 = makeLine('l3', 75, 0, 100, 0, { layer: 'CUT' });

    const res = joinEntities([l1, l2, l3]);
    expect(res.joinGroupCount).toBe(1);
    expect(res.consumedIds).toEqual(['l1', 'l2', 'l3']);
    expect(res.joinedEntities).toHaveLength(1);

    const merged = res.joinedEntities[0] as LineEntity;
    expect(merged.type).toBe('LINE');
    expect(merged.start).toEqual({ x: 0, y: 0 });
    expect(merged.end).toEqual({ x: 100, y: 0 });
    expect(merged.layer).toBe('CUT');
    expect(merged.color).toBe('#ff0000');
  });

  it('does NOT bridge collinear gaps belonging to two separate closed rectangles on the same baseline', () => {
    const r1: CADEntity[] = [
      makeLine('r1-b', 0, 0, 40, 0),
      makeLine('r1-r', 40, 0, 40, 30),
      makeLine('r1-t', 40, 30, 0, 30),
      makeLine('r1-l', 0, 30, 0, 0),
    ];
    const r2: CADEntity[] = [
      makeLine('r2-b', 60, 0, 100, 0),
      makeLine('r2-r', 100, 0, 100, 30),
      makeLine('r2-t', 100, 30, 60, 30),
      makeLine('r2-l', 60, 30, 60, 0),
    ];

    const res = joinEntities([...r1, ...r2]);
    expect(res.joinGroupCount).toBe(2);
    expect(res.joinedEntities).toHaveLength(2);
    for (const e of res.joinedEntities) {
      expect(e.type).toBe('POLYLINE');
      const p = e as PolylineEntity;
      expect(p.closed).toBe(true);
      expect(p.vertices).toHaveLength(4);
      expect(bulgedPolygonSignedAreaAndPerimeter(p.vertices, true).area).toBeCloseTo(1200, 5);
    }
  });

  it('chains scrambled LINE + reversed ARC + open POLYLINE within tolerance=1e-4 mm into closed bulged POLYLINE preserving closing bulge', () => {
    // 100x60 contour with bottom-right fillet R=10 and closing arc on top-left corner R=10:
    // Bottom: (10,0) -> (90,0)
    // BR fillet arc (CCW): center (90,10), R=10, 3π/2 -> 0 : (90,0) -> (100,10)
    // Right + Top as an open polyline (reversed order to test orientation reversal!): (10,60) -> (100,60) -> (100,10)
    // Left + TL closing arc: TL fillet center (10,50), R=10, π/2 -> π : (10,60) -> (0,50)
    // Left straight: (0,50) -> (0,10)
    // BL closing arc: center (10,10), R=10, π -> 3π/2 : (0,10) -> (10,0)
    const bottom = makeLine('s-bot', 10, 0, 90, 0, {
      layer: 'CUT',
      color: 'ByLayer',
      lineType: 'Continuous',
      lineWeight: '0.25',
    });
    const brArc = makeArc('s-br', 90, 10, 10, 1.5 * Math.PI, 0);
    // Deliberately reversed open polyline with tiny 5e-5 mm gap at (100,10)
    const rtPoly = makePoly(
      's-rt',
      [
        { x: 10, y: 60 },
        { x: 100, y: 60 },
        { x: 100, y: 10 + 5e-5 },
      ],
      false
    );
    const tlArc = makeArc('s-tl', 10, 50, 10, Math.PI / 2, Math.PI);
    const leftLine = makeLine('s-left', 0, 10, 0, 50); // deliberately reversed direction
    const blArc = makeArc('s-bl', 10, 10, 10, Math.PI, 1.5 * Math.PI);
    const circlePreserved = makeCircle('hole', 50, 30, 8);
    const lockedPreserved = makeLine('lk', 0, 0, 10, 0, { locked: true });

    const res = joinEntities([
      bottom,
      tlArc,
      rtPoly,
      circlePreserved,
      leftLine,
      brArc,
      lockedPreserved,
      blArc,
    ]);

    expect(res.joinGroupCount).toBe(1);
    expect(res.joinedEntities).toHaveLength(1);
    expect(res.entities).toHaveLength(3); // 1 joined polyline + 1 circle + 1 locked line

    const poly = res.joinedEntities[0] as PolylineEntity;
    expect(poly.type).toBe('POLYLINE');
    expect(poly.closed).toBe(true);
    // 3 fillet arcs + 3 straight sides + 1 corner (100,60) = 7 vertices, NO duplicated start vertex!
    expect(poly.vertices).toHaveLength(7);
    expect(dist(poly.vertices[0], poly.vertices[poly.vertices.length - 1])).toBeGreaterThan(1);

    // Closing segment (blArc) must retain exact bulge on the last vertex!
    expect(poly.vertices[poly.vertices.length - 1].bulge).toBeCloseTo(arcToBulge(Math.PI / 2), 6);

    const metrics = bulgedPolygonSignedAreaAndPerimeter(poly.vertices, true);
    const expectedArea = 100 * 60 - 3 * 100 * (1 - Math.PI / 4);
    expect(metrics.area).toBeCloseTo(expectedArea, 2);

    // Gap strictly larger than 1e-4 mm does NOT join
    const gapRes = joinEntities([
      makeLine('g1', 0, 0, 50, 0),
      makeLine('g2', 50, 2e-4, 50, 50),
    ]);
    expect(gapRes.joinGroupCount).toBe(0);
    expect(gapRes.joinedEntities).toHaveLength(0);
  });

  it('chains two semicircles (ARC + ARC) into a closed 2-vertex bulged POLYLINE', () => {
    const top = makeArc('a1', 0, 0, 20, 0, Math.PI);
    const bot = makeArc('a2', 0, 0, 20, Math.PI, 0);

    const res = joinEntities([top, bot]);
    expect(res.joinGroupCount).toBe(1);
    const poly = res.joinedEntities[0] as PolylineEntity;
    expect(poly.type).toBe('POLYLINE');
    expect(poly.closed).toBe(true);
    expect(poly.vertices).toHaveLength(2);
    expect(poly.vertices[0].bulge).toBeCloseTo(1, 6);
    expect(poly.vertices[1].bulge).toBeCloseTo(1, 6);
    expect(bulgedPolygonSignedAreaAndPerimeter(poly.vertices, true).area).toBeCloseTo(
      Math.PI * 400,
      4
    );
  });

  it('toggles POLYLINE closed/open cleanly via peditPolylineCloseOpen', () => {
    const open = makePoly(
      'p',
      [
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 50, y: 50, bulge: 0.5 },
        { x: 0, y: 0 }, // duplicated start vertex
      ],
      false
    );

    const closed = peditPolylineCloseOpen(open, true);
    expect(closed.closed).toBe(true);
    expect(closed.vertices).toHaveLength(3);
    expect(closed.vertices[2].bulge).toBeCloseTo(0.5, 9);

    const reopened = peditPolylineCloseOpen(closed, false);
    expect(reopened.closed).toBe(false);
    expect(reopened.vertices[2].bulge).toBeUndefined();

    // Rejects closing a 2-vertex straight polyline
    expect(() =>
      peditPolylineCloseOpen(makePoly('p2', [{ x: 0, y: 0 }, { x: 10, y: 0 }], false), true)
    ).toThrow(/3 đỉnh/);
  });

  it('explodes bulged POLYLINE into LINE + CCW ARC primitives inheriting style and round-trips losslessly with JOIN', () => {
    const cwBulge = arcToBulge(-Math.PI / 2); // CW inward notch
    const ccwBulge = arcToBulge(Math.PI / 2); // CCW outward corner
    const poly = makePoly(
      'profile',
      [
        { x: 0, y: 0 },
        { x: 80, y: 0, bulge: ccwBulge },
        { x: 100, y: 20 },
        { x: 100, y: 60 },
        { x: 20, y: 60, bulge: cwBulge },
        { x: 0, y: 40 },
      ],
      true,
      { layer: 'LASER', color: '#00ff00', lineType: 'Dashed', lineWeight: '0.50' }
    );

    const origMetrics = bulgedPolygonSignedAreaAndPerimeter(poly.vertices, true);
    const exploded = explodePolyline(poly);

    expect(exploded).toHaveLength(6);
    const lines = exploded.filter((e): e is LineEntity => e.type === 'LINE');
    const arcs = exploded.filter((e): e is ArcEntity => e.type === 'ARC');
    expect(lines).toHaveLength(4);
    expect(arcs).toHaveLength(2);

    for (const item of exploded) {
      const styled = item as StyledEntity;
      expect(styled.layer).toBe('LASER');
      expect(styled.color).toBe('#00ff00');
      expect(styled.lineType).toBe('Dashed');
      expect(styled.lineWeight).toBe('0.50');
    }

    // Both exploded arcs must be valid CCW arcs with exact sweep π/2 and radius 20
    for (const a of arcs) {
      expect(a.radius).toBeCloseTo(20, 6);
      expect(arcSweep(a)).toBeCloseTo(Math.PI / 2, 6);
    }

    // Full round-trip: EXPLODE -> JOIN reconstructs exact closed bulged POLYLINE with identical area & perimeter!
    const rejoined = joinEntities(exploded);
    expect(rejoined.joinGroupCount).toBe(1);
    const rebuilt = rejoined.joinedEntities[0] as PolylineEntity;
    expect(rebuilt.type).toBe('POLYLINE');
    expect(rebuilt.closed).toBe(true);
    expect(rebuilt.vertices).toHaveLength(6);

    const rebuiltMetrics = bulgedPolygonSignedAreaAndPerimeter(rebuilt.vertices, true);
    expect(rebuiltMetrics.area).toBeCloseTo(origMetrics.area, 5);
    expect(rebuiltMetrics.perimeter).toBeCloseTo(origMetrics.perimeter, 5);

    // Locked polyline cannot be exploded
    expect(() => explodePolyline({ ...poly, locked: true })).toThrow(/khóa/i);
  });

  it('reverses bulged open POLYLINE orientation and negates bulge accurately during JOIN', () => {
    const startLine = makeLine('l0', 0, 0, 20, 0);
    // Open bulged polyline going FROM (40,20) TO (20,0) with CW bulge -> must reverse to (20,0) -> (40,20) with CCW bulge!
    const bulgedOpen = makePoly(
      'p1',
      [
        { x: 40, y: 20 },
        { x: 30, y: 10, bulge: arcToBulge(-Math.PI / 2) },
        { x: 20, y: 0 },
      ],
      false
    );

    const res = joinEntities([startLine, bulgedOpen]);
    expect(res.joinGroupCount).toBe(1);
    const joined = res.joinedEntities[0] as PolylineEntity;
    expect(joined.closed).toBe(false);
    expect(joined.vertices).toHaveLength(4);
    expect(joined.vertices[0]).toEqual({ x: 0, y: 0 });
    expect(joined.vertices[1].x).toBeCloseTo(20, 6);
    expect(joined.vertices[1].y).toBeCloseTo(0, 6);
    // Reversed bulge is negated (+tan(π/8))
    expect(joined.vertices[1].bulge).toBeCloseTo(arcToBulge(Math.PI / 2), 6);
    expect(joined.vertices[2].x).toBeCloseTo(30, 6);
    expect(joined.vertices[2].y).toBeCloseTo(10, 6);
    expect(joined.vertices[2].bulge).toBeUndefined();
    expect(joined.vertices[3]).toEqual({ x: 40, y: 20 });
  });
});
