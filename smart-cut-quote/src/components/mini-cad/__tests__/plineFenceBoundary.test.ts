import { webcrypto } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type {
  ArcEntity,
  CircleEntity,
  LineEntity,
  Point2D,
  PolylineEntity,
} from '../../../lib/dxf-editor/types';
import {
  bulgeMidpoint,
  bulgeToArc,
  bulgedPolygonSignedAreaAndPerimeter,
  pointToBulgedSegment,
} from '../bulgeGeometry';
import { createNormalizedEllipse } from '../ellipseSplineGeometry';
import { createRay, createXLine } from '../xlineRayGeometry';
import type { AnyCadEntity } from '../cadEntities';
import {
  addPolylineVertexAfter,
  applyFenceModify,
  convertPolylineSegmentToArc,
  convertPolylineSegmentToLine,
  extractBoundaryContours,
  extractPolylineGrips,
  removePolylineVertex,
  stretchPolylineSegment,
  stretchPolylineVertex,
} from '../plineFenceBoundary';

vi.stubGlobal('crypto', webcrypto);

const style = {
  layer: 'CUT',
  color: '#ffffff',
  visible: true,
  locked: false,
  lineType: 'CONTINUOUS',
  lineWeight: '0.25',
};

function expectPointClose(actual: Point2D, x: number, y: number, digits = 5) {
  expect(actual.x).toBeCloseTo(x, digits);
  expect(actual.y).toBeCloseTo(y, digits);
}

// ============================================================================
// #31A — Multi-Functional POLYLINE Vertex & Midpoint Editing
// ============================================================================

describe('F-PLINE-VERTEX-FENCE — Polyline Multi-Functional Grips', () => {
  const rect: PolylineEntity = {
    id: 'rect-1',
    type: 'POLYLINE',
    vertices: [
      { x: 0, y: 0, bulge: 0 },
      { x: 100, y: 0, bulge: 0 },
      { x: 100, y: 50, bulge: 0 },
      { x: 0, y: 50, bulge: 0 },
    ],
    closed: true,
    ...style,
  };

  it('extractPolylineGrips emits vertex grips and exact midpoint grips (including bulged arc apex)', () => {
    const bulged: PolylineEntity = {
      ...rect,
      vertices: [
        { x: 0, y: 0, bulge: 1 }, // semicircle bulging downward to (50, -50)
        { x: 100, y: 0, bulge: 0 },
        { x: 100, y: 50, bulge: 0 },
        { x: 0, y: 50, bulge: 0 },
      ],
    };
    const grips = extractPolylineGrips(bulged);
    const vGrips = grips.filter((g) => g.kind === 'vertex');
    const mGrips = grips.filter((g) => g.kind === 'seg-mid');
    expect(vGrips).toHaveLength(4);
    expect(mGrips).toHaveLength(4);
    expect(mGrips[0].isArc).toBe(true);
    expectPointClose(mGrips[0].point, 50, -50);
    expect(mGrips[0].actions).toContain('convert-to-line');
    expect(mGrips[1].isArc).toBe(false);
    expectPointClose(mGrips[1].point, 100, 25);
    expect(mGrips[1].actions).toContain('convert-to-arc');
  });

  it('stretchPolylineVertex moves vertex immutably and rejects zero-length collapse', () => {
    const snap = structuredClone(rect);
    const stretched = stretchPolylineVertex(rect, 2, { x: 120, y: 60 });
    expectPointClose(stretched.vertices[2], 120, 60);
    expect(rect).toEqual(snap);

    expect(() => stretchPolylineVertex(rect, 2, { x: 100, y: 0 })).toThrow();
    expect(() => stretchPolylineVertex(rect, 9, { x: 10, y: 10 })).toThrow();
  });

  it('addPolylineVertexAfter inserts vertex and handles bulged segment split seamlessly', () => {
    const withNotch = addPolylineVertexAfter(rect, 0, { x: 50, y: -15 });
    expect(withNotch.vertices).toHaveLength(5);
    expectPointClose(withNotch.vertices[1], 50, -15);
    expectPointClose(withNotch.vertices[2], 100, 0);

    // Splitting a bulged semicircle at an exact on-arc point preserves circular curvature
    const semi: PolylineEntity = {
      id: 'semi-open',
      type: 'POLYLINE',
      vertices: [
        { x: 0, y: 0, bulge: 1 }, // center (50, 0), R = 50, bottom semicircle
        { x: 100, y: 0, bulge: 0 },
      ],
      closed: false,
      ...style,
    };
    const splitOnArc = addPolylineVertexAfter(semi, 0, { x: 50, y: -50 });
    expect(splitOnArc.vertices).toHaveLength(3);
    // Both sub-arcs are 90° CCW quarters => bulge = tan(π/8) = √2 - 1
    expect(splitOnArc.vertices[0].bulge).toBeCloseTo(Math.SQRT2 - 1, 6);
    expect(splitOnArc.vertices[1].bulge).toBeCloseTo(Math.SQRT2 - 1, 6);

    // Pulling a new corner off the arc resets sub-segments to straight while keeping neighbor bulges
    const splitOffArc = addPolylineVertexAfter(semi, 0, { x: 50, y: 30 });
    expect(splitOffArc.vertices[0].bulge).toBe(0);
    expect(splitOffArc.vertices[1].bulge).toBe(0);
  });

  it('removePolylineVertex enforces >= 2 open and >= 3 closed minimum vertices', () => {
    const tri = removePolylineVertex(rect, 2);
    expect(tri.vertices).toHaveLength(3);
    // Removing from 3-vertex closed polyline must throw
    expect(() => removePolylineVertex(tri, 0)).toThrow(/3 đỉnh/);

    const open3: PolylineEntity = {
      id: 'open-3',
      type: 'POLYLINE',
      vertices: [
        { x: 0, y: 0 },
        { x: 50, y: 10 },
        { x: 100, y: 0 },
      ],
      closed: false,
      ...style,
    };
    const open2 = removePolylineVertex(open3, 1);
    expect(open2.vertices).toHaveLength(2);
    // Removing from 2-vertex open polyline must throw
    expect(() => removePolylineVertex(open2, 0)).toThrow(/2 đỉnh/);
  });

  it('convertPolylineSegmentToArc, stretchPolylineSegment & convertPolylineSegmentToLine compute exact bulge = tan(Δθ/4)', () => {
    // Convert top edge (100, 50) -> (0, 50) to an upward semicircle passing through (50, 100)
    // Wait: chord direction is (-100, 0); midpoint is (50, 50); point (50, 100) lies on right normal -> CW -> bulge = -1?
    // Wait: let's check cross((50,100)-(100,50), (0,50)-(50,100)) = cross((-50,50), (-50,-50)) = (-50)(-50) - (50)(-50) = +5000 > 0 => CCW bulge = +1!
    const arch = convertPolylineSegmentToArc(rect, 2, { x: 50, y: 100 });
    expect(arch.vertices[2].bulge).toBeCloseTo(1, 9);
    const arcInfo = bulgeToArc(arch.vertices[2], arch.vertices[3], arch.vertices[2].bulge);
    expect(arcInfo).not.toBeNull();
    expectPointClose(arcInfo!.center, 50, 50);
    expect(arcInfo!.radius).toBeCloseTo(50, 9);
    expectPointClose(
      bulgeMidpoint(arch.vertices[2], arch.vertices[3], arch.vertices[2].bulge),
      50,
      100
    );

    // Stretch bulged arc segment through new apex (50, 75) -> sagitta = 25, bulge = 25 / 50 = 0.5
    const stretchedArc = stretchPolylineSegment(arch, 2, { x: 50, y: 75 });
    expect(stretchedArc.vertices[2].bulge).toBeCloseTo(0.5, 9);
    expect(
      pointToBulgedSegment(
        { x: 50, y: 75 },
        stretchedArc.vertices[2],
        stretchedArc.vertices[3],
        stretchedArc.vertices[2].bulge
      ).distance
    ).toBeCloseTo(0, 9);

    // Stretch straight segment (right edge 1: (100,0)->(100,50)) parallel to x = 130
    const stretchedStraight = stretchPolylineSegment(rect, 1, { x: 130, y: 25 });
    expectPointClose(stretchedStraight.vertices[1], 130, 0);
    expectPointClose(stretchedStraight.vertices[2], 130, 50);

    // Convert arc back to straight line (bulge = 0)
    const backToLine = convertPolylineSegmentToLine(arch, 2);
    expect(backToLine.vertices[2].bulge).toBe(0);

    // Collinear point rejected by convertPolylineSegmentToArc
    expect(() => convertPolylineSegmentToArc(rect, 0, { x: 50, y: 0 })).toThrow();
  });
});

// ============================================================================
// #31B — TRIM / EXTEND Fence (F)
// ============================================================================

describe('F-PLINE-VERTEX-FENCE — TRIM / EXTEND Fence (applyFenceModify)', () => {
  it('trims 4 overhanging ribs in 1 pure batch without mutating input array', () => {
    const boundary: LineEntity = {
      id: 'wall',
      type: 'LINE',
      start: { x: 50, y: 0 },
      end: { x: 50, y: 100 },
      ...style,
    };
    const ribs: LineEntity[] = [20, 40, 60, 80].map((y, i) => ({
      id: `rib-${i + 1}`,
      type: 'LINE',
      start: { x: 0, y },
      end: { x: 80, y },
      ...style,
    }));
    const scene: AnyCadEntity[] = [boundary, ...ribs];
    const snapshot = structuredClone(scene);

    // Vertical fence at x = 65 sweeping across all 4 overhanging tails
    const res = applyFenceModify(
      [
        { x: 65, y: 10 },
        { x: 65, y: 90 },
      ],
      'trim',
      scene
    );

    expect(res.count).toBe(4);
    expect(res.modifiedIds).toEqual(['rib-1', 'rib-2', 'rib-3', 'rib-4']);
    expect(scene).toEqual(snapshot); // immutable!

    for (let i = 1; i <= 4; i++) {
      const trimmed = res.nextEntities.find((e) => e.id === `rib-${i}`) as LineEntity;
      expectPointClose(trimmed.start, 0, i * 20);
      expectPointClose(trimmed.end, 50, i * 20);
    }
    // Boundary wall untouched
    expect(res.nextEntities.find((e) => e.id === 'wall')).toEqual(boundary);
  });

  it('extends 3 short lines up to a boundary wall in 1 pure batch with mode = extend', () => {
    const wall: LineEntity = {
      id: 'wall',
      type: 'LINE',
      start: { x: 100, y: 0 },
      end: { x: 100, y: 100 },
      ...style,
    };
    const shortLines: LineEntity[] = [20, 50, 80].map((y, i) => ({
      id: `s-${i + 1}`,
      type: 'LINE',
      start: { x: 0, y },
      end: { x: 60, y },
      ...style,
    }));
    const scene: AnyCadEntity[] = [wall, ...shortLines];

    // Fence crosses near the right half (x = 45 > midpoint 30) of all 3 short lines
    const res = applyFenceModify(
      [
        { x: 45, y: 10 },
        { x: 45, y: 90 },
      ],
      'extend',
      scene
    );

    expect(res.count).toBe(3);
    expect(res.modifiedIds).toEqual(['s-1', 's-2', 's-3']);
    for (let i = 1; i <= 3; i++) {
      const ext = res.nextEntities.find((e) => e.id === `s-${i}`) as LineEntity;
      expectPointClose(ext.start, 0, ext.start.y);
      expectPointClose(ext.end, 100, ext.end.y);
    }
  });

  it('preserves XLINE -> RAY -> LINE trim promotion across a 2-segment U-fence', () => {
    const leftWall: LineEntity = {
      id: 'wL',
      type: 'LINE',
      start: { x: 20, y: -50 },
      end: { x: 20, y: 50 },
      ...style,
    };
    const rightWall: LineEntity = {
      id: 'wR',
      type: 'LINE',
      start: { x: 80, y: -50 },
      end: { x: 80, y: 50 },
      ...style,
    };
    const xline = createXLine({
      id: 'guide-1',
      origin: { x: 50, y: 0 },
      mode: 'hor',
      layer: 'GUIDE',
      color: '#00ffff',
    });

    // 4-point U-fence going ABOVE the walls (y=60 > wall top y=50) cuts left tail (x=5) then right tail (x=95)
    const res = applyFenceModify(
      [
        { x: 5, y: -20 },
        { x: 5, y: 60 },
        { x: 95, y: 60 },
        { x: 95, y: -20 },
      ],
      'trim',
      [leftWall, rightWall, xline]
    );

    expect(res.count).toBe(2);
    const promoted = res.nextEntities.find((e) => e.id === 'guide-1');
    expect(promoted).toBeDefined();
    expect(promoted!.type).toBe('LINE');
    expect((promoted as { cncIntent?: string }).cncIntent).toBe('cut');
    if (promoted!.type === 'LINE') {
      expectPointClose(promoted.start, 20, 0);
      expectPointClose(promoted.end, 80, 0);
    }

    // Single-side trim of RAY promotes directly to LINE
    const ray = createRay({
      id: 'ray-1',
      origin: { x: 20, y: 10 },
      angleDeg: 0,
      layer: 'GUIDE',
      color: '#00ffff',
    });
    const rayRes = applyFenceModify(
      [
        { x: 95, y: 0 },
        { x: 95, y: 20 },
      ],
      'trim',
      [rightWall, ray]
    );
    const promotedFromRay = rayRes.nextEntities.find((e) => e.id === 'ray-1');
    expect(promotedFromRay!.type).toBe('LINE');
    expect((promotedFromRay as { cncIntent?: string }).cncIntent).toBe('cut');
  });

  it('trims CIRCLE and ARC crossed by a fence and rejects degenerate fences', () => {
    const circle: CircleEntity = {
      id: 'c-fence',
      type: 'CIRCLE',
      center: { x: 0, y: 0 },
      radius: 20,
      ...style,
    };
    const cutter: LineEntity = {
      id: 'h-cut',
      type: 'LINE',
      start: { x: -30, y: 0 },
      end: { x: 30, y: 0 },
      ...style,
    };
    // Fence crosses top half of circle at (0, 20) -> trims top semicircle leaving bottom ARC
    const res = applyFenceModify(
      [
        { x: 0, y: 10 },
        { x: 0, y: 30 },
      ],
      'trim',
      [circle, cutter]
    );
    expect(res.count).toBe(1);
    const trimmed = res.nextEntities.find((e) => e.id === 'c-fence');
    expect(trimmed!.type).toBe('ARC');

    // Degenerate fences rejected
    expect(() => applyFenceModify([{ x: 0, y: 0 }], 'trim', [circle])).toThrow();
    expect(() =>
      applyFenceModify(
        [
          { x: 5, y: 5 },
          { x: 5, y: 5 },
        ],
        'trim',
        [circle]
      )
    ).toThrow();
  });

  it('skips locked targets while still allowing visible locked entities as cutting boundaries', () => {
    const lockedBoundary: LineEntity = {
      id: 'locked-wall',
      type: 'LINE',
      start: { x: 50, y: 0 },
      end: { x: 50, y: 100 },
      ...style,
      locked: true,
    };
    const lockedRib: LineEntity = {
      id: 'locked-rib',
      type: 'LINE',
      start: { x: 0, y: 30 },
      end: { x: 80, y: 30 },
      ...style,
      locked: true,
    };
    const openRib: LineEntity = {
      id: 'open-rib',
      type: 'LINE',
      start: { x: 0, y: 60 },
      end: { x: 80, y: 60 },
      ...style,
    };

    const res = applyFenceModify(
      [
        { x: 65, y: 10 },
        { x: 65, y: 90 },
      ],
      'trim',
      [lockedBoundary, lockedRib, openRib]
    );

    expect(res.count).toBe(1);
    expect(res.modifiedIds).toEqual(['open-rib']);
    expect(res.nextEntities.find((e) => e.id === 'locked-rib')).toEqual(lockedRib);
    const trimmedOpen = res.nextEntities.find((e) => e.id === 'open-rib') as LineEntity;
    expectPointClose(trimmedOpen.end, 50, 60);
  });
});

// ============================================================================
// #32 — BOUNDARY (BO / BPOLY) Planar Arrangement & Island Extraction
// ============================================================================

describe('F-BOUNDARY-CONTOUR — extractBoundaryContours (BO / BPOLY)', () => {
  const hashLines: LineEntity[] = [
    { id: 'h1', type: 'LINE', start: { x: -15, y: 0 }, end: { x: 115, y: 0 }, ...style },
    { id: 'h2', type: 'LINE', start: { x: -15, y: 60 }, end: { x: 115, y: 60 }, ...style },
    { id: 'v1', type: 'LINE', start: { x: 0, y: -15 }, end: { x: 0, y: 75 }, ...style },
    { id: 'v2', type: 'LINE', start: { x: 100, y: -15 }, end: { x: 100, y: 75 }, ...style },
  ];

  it('extracts exact closed 4-vertex [CUT] POLYLINE from 4 overlapping # overhanging lines without mutating sources', () => {
    const snapshot = structuredClone(hashLines);
    const res = extractBoundaryContours({ x: 50, y: 30 }, hashLines, {
      layer: 'CONTOUR',
      color: '#00ff00',
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.contours).toHaveLength(1);
    expect(res.islands).toHaveLength(0);
    expect(res.outer.type).toBe('POLYLINE');
    expect(res.outer.closed).toBe(true);
    expect(res.outer.cncIntent).toBe('cut');
    expect(res.outer.layer).toBe('CONTOUR');
    expect(res.outer.vertices).toHaveLength(4);

    const metrics = bulgedPolygonSignedAreaAndPerimeter(res.outer.vertices, true);
    expect(metrics.area).toBeCloseTo(6000, 4);
    expect(metrics.perimeter).toBeCloseTo(320, 4);

    // Source construction guides completely untouched!
    expect(hashLines).toEqual(snapshot);
  });

  it('preserves exact circular arc bulge for mixed LINE + CIRCLE D-shape regions', () => {
    const circle: CircleEntity = {
      id: 'c1',
      type: 'CIRCLE',
      center: { x: 50, y: 50 },
      radius: 20,
      ...style,
    };
    const cutter: LineEntity = {
      id: 'l-cut',
      type: 'LINE',
      start: { x: 50, y: 0 },
      end: { x: 50, y: 100 },
      ...style,
    };

    const res = extractBoundaryContours({ x: 60, y: 50 }, [circle, cutter]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    // Right half-circle area = 0.5 * π * 20^2 = 200π
    const metrics = bulgedPolygonSignedAreaAndPerimeter(res.outer.vertices, true);
    expect(metrics.area).toBeCloseTo(200 * Math.PI, 3);
    // Must contain exact bulged arc segment (not polygonal approximation!)
    expect(res.outer.vertices.some((v) => Math.abs(v.bulge ?? 0) > 0.1)).toBe(true);
  });

  it('extracts mixed LINE + ARC rounded-end boundary preserving exact bulge', () => {
    const bottom: LineEntity = { id: 'b', type: 'LINE', start: { x: 0, y: 0 }, end: { x: 60, y: 0 }, ...style };
    const top: LineEntity = { id: 't', type: 'LINE', start: { x: 0, y: 40 }, end: { x: 60, y: 40 }, ...style };
    const left: LineEntity = { id: 'l', type: 'LINE', start: { x: 0, y: 0 }, end: { x: 0, y: 40 }, ...style };
    const rightArc: ArcEntity = {
      id: 'r',
      type: 'ARC',
      center: { x: 60, y: 20 },
      radius: 20,
      startAngle: -Math.PI / 2,
      endAngle: Math.PI / 2,
      ...style,
    };

    const res = extractBoundaryContours({ x: 30, y: 20 }, [bottom, top, left, rightArc]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const expectedArea = 60 * 40 + 0.5 * Math.PI * 20 * 20;
    const metrics = bulgedPolygonSignedAreaAndPerimeter(res.outer.vertices, true);
    expect(metrics.area).toBeCloseTo(expectedArea, 3);
    expect(res.outer.vertices.some((v) => Math.abs(v.bulge ?? 0) > 0.9)).toBe(true);
  });

  it('detects depth-1 interior islands (CIRCLE, POLYLINE, ELLIPSE) when detectIslands = true and omits them when false', () => {
    const holeCircle: CircleEntity = {
      id: 'hole-c',
      type: 'CIRCLE',
      center: { x: 25, y: 30 },
      radius: 8,
      ...style,
    };
    const innerBossInsideHole: CircleEntity = {
      id: 'nested-boss',
      type: 'CIRCLE',
      center: { x: 25, y: 30 },
      radius: 3,
      ...style,
    };
    const holeEllipse = createNormalizedEllipse({
      id: 'hole-el',
      center: { x: 70, y: 30 },
      axis1EndpointOrLen: 12,
      axis2Len: 6,
      layer: 'CUT',
      color: '#ffffff',
    });

    const scene: AnyCadEntity[] = [...hashLines, holeCircle, innerBossInsideHole, holeEllipse];

    // Pick in outer plate region (not inside holes)
    const withIslands = extractBoundaryContours({ x: 50, y: 10 }, scene, { detectIslands: true });
    expect(withIslands.ok).toBe(true);
    if (!withIslands.ok) return;

    expect(withIslands.outer.closed).toBe(true);
    // Depth-1 islands: holeCircle (R=8) + holeEllipse (12x6); nested-boss (R=3 inside R=8) excluded!
    expect(withIslands.islands).toHaveLength(2);
    expect(withIslands.contours).toHaveLength(3);
    const islandAreas = withIslands.islands
      .map((isl) => bulgedPolygonSignedAreaAndPerimeter(isl.vertices, true).area)
      .sort((a, b) => a - b);
    expect(islandAreas[0]).toBeCloseTo(Math.PI * 64, 2); // R=8 circle
    expect(islandAreas[1]).toBeCloseTo(Math.PI * 12 * 6, 0); // 12x6 ellipse (72-seg polygon)

    // With detectIslands = false: only outer loop returned
    const outerOnly = extractBoundaryContours({ x: 50, y: 10 }, scene, { detectIslands: false });
    expect(outerOnly.ok).toBe(true);
    if (!outerOnly.ok) return;
    expect(outerOnly.islands).toHaveLength(0);
    expect(outerOnly.contours).toHaveLength(1);

    // Picking inside nested-boss returns ONLY the minimal R=3 circle!
    const pickBoss = extractBoundaryContours({ x: 25, y: 30 }, scene, { detectIslands: true });
    expect(pickBoss.ok).toBe(true);
    if (!pickBoss.ok) return;
    expect(pickBoss.islands).toHaveLength(0);
    expect(bulgedPolygonSignedAreaAndPerimeter(pickBoss.outer.vertices, true).area).toBeCloseTo(
      Math.PI * 9,
      2
    );
  });

  it('extracts only the picked room in a multi-cell partitioned rectangle', () => {
    const divider: LineEntity = {
      id: 'div',
      type: 'LINE',
      start: { x: 40, y: -10 },
      end: { x: 40, y: 70 },
      ...style,
    };
    const leftRoom = extractBoundaryContours({ x: 20, y: 30 }, [...hashLines, divider]);
    expect(leftRoom.ok).toBe(true);
    if (!leftRoom.ok) return;
    expect(bulgedPolygonSignedAreaAndPerimeter(leftRoom.outer.vertices, true).area).toBeCloseTo(
      40 * 60,
      3
    );

    const rightRoom = extractBoundaryContours({ x: 70, y: 30 }, [...hashLines, divider]);
    expect(rightRoom.ok).toBe(true);
    if (!rightRoom.ok) return;
    expect(bulgedPolygonSignedAreaAndPerimeter(rightRoom.outer.vertices, true).area).toBeCloseTo(
      60 * 60,
      3
    );
  });

  it('returns { ok: false, error, gapPoints } highlighting open endpoints for open/gapped regions', () => {
    // Open 3-sided U-shape
    const uShape: LineEntity[] = [
      { id: 'u1', type: 'LINE', start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, ...style },
      { id: 'u2', type: 'LINE', start: { x: 100, y: 0 }, end: { x: 100, y: 50 }, ...style },
      { id: 'u3', type: 'LINE', start: { x: 100, y: 50 }, end: { x: 0, y: 50 }, ...style },
    ];
    const openRes = extractBoundaryContours({ x: 50, y: 25 }, uShape);
    expect(openRes.ok).toBe(false);
    if (openRes.ok) return;
    expect(openRes.error.length).toBeGreaterThan(5);
    expect(openRes.gapPoints).toHaveLength(2);
    expect(openRes.gapPoints.some((p) => Math.hypot(p.x - 0, p.y - 0) < 1e-3)).toBe(true);
    expect(openRes.gapPoints.some((p) => Math.hypot(p.x - 0, p.y - 50) < 1e-3)).toBe(true);

    // 4-sided rectangle with a 2 mm gap at the top-right corner
    const gappedRect: LineEntity[] = [
      { id: 'g1', type: 'LINE', start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, ...style },
      { id: 'g2', type: 'LINE', start: { x: 100, y: 0 }, end: { x: 100, y: 48 }, ...style },
      { id: 'g3', type: 'LINE', start: { x: 98, y: 50 }, end: { x: 0, y: 50 }, ...style },
      { id: 'g4', type: 'LINE', start: { x: 0, y: 50 }, end: { x: 0, y: 0 }, ...style },
    ];
    const gapRes = extractBoundaryContours({ x: 50, y: 25 }, gappedRect);
    expect(gapRes.ok).toBe(false);
    if (gapRes.ok) return;
    expect(gapRes.gapPoints).toHaveLength(2);
    expect(gapRes.gapPoints.some((p) => Math.hypot(p.x - 100, p.y - 48) < 1e-3)).toBe(true);
    expect(gapRes.gapPoints.some((p) => Math.hypot(p.x - 98, p.y - 50) < 1e-3)).toBe(true);

    // Seed point strictly outside all closed contours
    const outsideRes = extractBoundaryContours({ x: 200, y: 200 }, hashLines);
    expect(outsideRes.ok).toBe(false);

    // Seed point directly on boundary edge
    const onEdgeRes = extractBoundaryContours({ x: 50, y: 0 }, hashLines);
    expect(onEdgeRes.ok).toBe(false);
  });
});
