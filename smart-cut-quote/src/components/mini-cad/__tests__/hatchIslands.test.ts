import { describe, expect, it } from 'vitest';
import type { CircleEntity, LineEntity, Point2D, PolylineEntity } from '../../../lib/dxf-editor/types';
import { bulgedPolygonSignedAreaAndPerimeter } from '../bulgeGeometry';
import { asStoreCadEntity, type AnyCadEntity } from '../cadEntities';
import { createNormalizedEllipse } from '../ellipseSplineGeometry';
import {
  ANSI31_BASE_SPACING,
  HATCH_MIN_SCALE,
  computeHatchBoundingBox,
  createHatchEntity,
  entityToClosedHatchLoop,
  generateHatchStrokeSegments,
  isPointInHatchRegion,
  resolveHatchLoopsWithIslands,
  sampleHatchLoopPolygon,
} from '../hatchEngine';
import { createOblongSlot } from '../polygonSlotGeometry';
import { pointSnap } from '../pointSnap';

const baseStyle = {
  layer: 'CUT',
  color: '#a4e7c2',
  visible: true,
  locked: false,
};

function makeRectPolyline(
  id: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): PolylineEntity {
  return {
    id,
    type: 'POLYLINE',
    vertices: [
      { x: x0, y: y0, bulge: 0 },
      { x: x1, y: y0, bulge: 0 },
      { x: x1, y: y1, bulge: 0 },
      { x: x0, y: y1, bulge: 0 },
    ],
    closed: true,
    ...baseStyle,
  };
}

function makeCircle(id: string, cx: number, cy: number, radius: number): CircleEntity {
  return {
    id,
    type: 'CIRCLE',
    center: { x: cx, y: cy },
    radius,
    ...baseStyle,
  };
}

describe('#24 F-HATCH-ISLANDS (hatchEngine)', () => {
  it('converts CIRCLE into an exact 2-semicircle bulge=1 HatchLoop and full ELLIPSE into a closed sampled loop', () => {
    const circle = makeCircle('c-1', 50, 30, 15);
    const circleLoop = entityToClosedHatchLoop(circle);
    expect(circleLoop).not.toBeNull();
    expect(circleLoop!.closed).toBe(true);
    expect(circleLoop!.vertices).toHaveLength(2);
    expect(circleLoop!.vertices[0].bulge).toBe(1);
    expect(circleLoop!.vertices[1].bulge).toBe(1);

    // Exact area and perimeter from 2 semicircular bulge=1 segments
    const metrics = bulgedPolygonSignedAreaAndPerimeter(circleLoop!.vertices, true);
    expect(metrics.area).toBeCloseTo(Math.PI * 15 * 15, 6);
    expect(metrics.perimeter).toBeCloseTo(2 * Math.PI * 15, 6);

    const fullEllipse = createNormalizedEllipse({
      id: 'el-full',
      center: { x: 40, y: 40 },
      axis1EndpointOrLen: 20,
      axis2Len: 10,
      rotationDeg: 20,
      layer: 'CUT',
      color: '#a4e7c2',
    });
    const ellipseLoop = entityToClosedHatchLoop(fullEllipse);
    expect(ellipseLoop).not.toBeNull();
    expect(ellipseLoop!.closed).toBe(true);
    expect(ellipseLoop!.vertices.length).toBeGreaterThanOrEqual(60);

    // Partial elliptical arc is NOT a closed contour
    const partialEllipse = createNormalizedEllipse({
      id: 'el-arc',
      center: { x: 40, y: 40 },
      axis1EndpointOrLen: 20,
      axis2Len: 10,
      startParam: 0,
      endParam: Math.PI,
      layer: 'CUT',
      color: '#a4e7c2',
    });
    expect(entityToClosedHatchLoop(partialEllipse)).toBeNull();
  });

  it('detects depth-1 interior islands (circular hole + oblong slot + ellipse) and excludes depth-2 nested contours', () => {
    const plate = makeRectPolyline('plate', 0, 0, 120, 70);
    const bore = makeCircle('bore-1', 30, 35, 12);
    const innerPinInsideBore = makeCircle('pin-depth2', 30, 35, 4);
    const slot = createOblongSlot({
      center: { x: 82, y: 35 },
      lengthMode: 'centerToCenter',
      length: 22,
      width: 12,
      angleDeg: 0,
      layer: 'CUT',
      color: '#a4e7c2',
    });
    slot.id = 'slot-1';
    const outsideCircle = makeCircle('outside', 200, 35, 10);

    const entities: AnyCadEntity[] = [plate, bore, innerPinInsideBore, slot, outsideCircle];

    // Resolve by outer entity ID
    const resolvedById = resolveHatchLoopsWithIslands(entities, 'plate', true);
    expect(resolvedById.outerEntityId).toBe('plate');
    expect(resolvedById.islandEntityIds).toHaveLength(2);
    expect(resolvedById.islandEntityIds).toContain('bore-1');
    expect(resolvedById.islandEntityIds).toContain('slot-1');
    expect(resolvedById.islandEntityIds).not.toContain('pin-depth2'); // depth-2 excluded
    expect(resolvedById.islandEntityIds).not.toContain('outside');

    // Resolve by interior pick point inside plate \ (bore U slot)
    const resolvedByPt = resolveHatchLoopsWithIslands(entities, { x: 5, y: 5 }, true);
    expect(resolvedByPt.outerEntityId).toBe('plate');
    expect(resolvedByPt.islandEntityIds).toEqual(resolvedById.islandEntityIds);

    // Resolve by interior pick point inside deepest nested pin -> selects pin with 0 islands
    const resolvedDeep = resolveHatchLoopsWithIslands(entities, { x: 30, y: 35 }, true);
    expect(resolvedDeep.outerEntityId).toBe('pin-depth2');
    expect(resolvedDeep.islandEntityIds).toHaveLength(0);

    // detectIslands = false ignores interior islands
    const noIslands = resolveHatchLoopsWithIslands(entities, 'plate', false);
    expect(noIslands.islandLoops).toHaveLength(0);
    expect(noIslands.islandEntityIds).toHaveLength(0);
  });

  it('resolves a closed region formed by 4 separate LINE entities when picking an interior point', () => {
    const lines: LineEntity[] = [
      { id: 'l1', type: 'LINE', start: { x: 0, y: 0 }, end: { x: 50, y: 0 }, ...baseStyle },
      { id: 'l2', type: 'LINE', start: { x: 50, y: 0 }, end: { x: 50, y: 40 }, ...baseStyle },
      { id: 'l3', type: 'LINE', start: { x: 50, y: 40 }, end: { x: 0, y: 40 }, ...baseStyle },
      { id: 'l4', type: 'LINE', start: { x: 0, y: 40 }, end: { x: 0, y: 0 }, ...baseStyle },
    ];
    const hole = makeCircle('h1', 25, 20, 8);
    const resolved = resolveHatchLoopsWithIslands([...lines, hole], { x: 5, y: 5 }, true);
    expect(resolved.outerLoop.vertices).toHaveLength(4);
    expect(resolved.islandEntityIds).toEqual(['h1']);
  });

  it('clips ANSI31 hatch strokes strictly outside circular hole and oblong slot islands', () => {
    const plate = makeRectPolyline('plate', 0, 0, 120, 70);
    const bore = makeCircle('bore', 32, 35, 14);
    const slot = createOblongSlot({
      center: { x: 84, y: 35 },
      lengthMode: 'centerToCenter',
      length: 20,
      width: 14,
      angleDeg: 0,
      layer: 'CUT',
      color: '#a4e7c2',
    });
    slot.id = 'slot';

    const resolved = resolveHatchLoopsWithIslands([plate, bore, slot], 'plate', true);
    const hatch = createHatchEntity({
      id: 'hatch-ansi31',
      pattern: 'ANSI31',
      scale: 1,
      angleDeg: 0,
      loops: [resolved.outerLoop, ...resolved.islandLoops],
      layer: 'HATCH',
      color: '#64748b',
    });

    expect(hatch.type).toBe('HATCH');
    expect(hatch.cncIntent).toBe('non-cut');
    expect(hatch.solid).toBe(false);

    const strokes = generateHatchStrokeSegments(hatch);
    expect(strokes.length).toBeGreaterThan(20);

    const slotLoop = resolved.islandLoops[resolved.islandEntityIds.indexOf('slot')];
    const slotPoly = sampleHatchLoopPolygon(slotLoop, 64);

    // Every generated stroke midpoint (and interior sample points) MUST stay inside the plate
    // and strictly outside BOTH the circular bore and the oblong slot!
    for (const [a, b] of strokes) {
      // Stroke direction is 45° (dx ≈ dy)
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      expect(Math.abs(dx - dy)).toBeLessThan(1e-5);

      for (const t of [0.25, 0.5, 0.75]) {
        const pt: Point2D = { x: a.x + t * dx, y: a.y + t * dy };
        expect(pt.x).toBeGreaterThanOrEqual(-1e-3);
        expect(pt.x).toBeLessThanOrEqual(120 + 1e-3);
        expect(pt.y).toBeGreaterThanOrEqual(-1e-3);
        expect(pt.y).toBeLessThanOrEqual(70 + 1e-3);

        // Must never cross inside circular bore (radius 14)
        const dBore = Math.hypot(pt.x - 32, pt.y - 35);
        expect(dBore).toBeGreaterThanOrEqual(14 - 0.05);

        // Must never cross inside oblong slot (center (84,35), c2c=20 -> caps at x=74 and x=94, r=7)
        const clampedX = Math.max(74, Math.min(94, pt.x));
        const dSlotCenterline = Math.hypot(pt.x - clampedX, pt.y - 35);
        expect(dSlotCenterline).toBeGreaterThanOrEqual(7 - 0.05);

        // Also verified by region even-odd membership
        expect(isPointInHatchRegion(pt, hatch)).toBe(true);
      }
    }

    // Center of bore and center of slot are NOT in hatched region
    expect(isPointInHatchRegion({ x: 32, y: 35 }, hatch)).toBe(false);
    expect(isPointInHatchRegion({ x: 84, y: 35 }, hatch)).toBe(false);
    expect(slotPoly.length).toBeGreaterThan(20);
  });

  it('generates ANSI32 steel double-line pairs, respects rotation angle & scale, and returns [] for SOLID', () => {
    const square = makeRectPolyline('sq', 0, 0, 60, 60);
    const resolved = resolveHatchLoopsWithIslands([square], 'sq', false);

    // ANSI31 with scale = 2 has roughly half the strokes of scale = 1
    const hScale1 = createHatchEntity({
      pattern: 'ANSI31',
      scale: 1,
      angleDeg: 0,
      loops: [resolved.outerLoop],
    });
    const hScale2 = createHatchEntity({
      pattern: 'ANSI31',
      scale: 2,
      angleDeg: 0,
      loops: [resolved.outerLoop],
    });
    const s1 = generateHatchStrokeSegments(hScale1);
    const s2 = generateHatchStrokeSegments(hScale2);
    expect(s1.length).toBeGreaterThan(Math.floor((60 * Math.SQRT2) / ANSI31_BASE_SPACING) - 3);
    expect(s2.length).toBeLessThan(s1.length * 0.6);

    // ANSI31 rotated by +45° -> total angle 90° (vertical strokes: dx ≈ 0)
    const hRot45 = createHatchEntity({
      pattern: 'ANSI31',
      scale: 1.5,
      angleDeg: 45,
      loops: [resolved.outerLoop],
    });
    const sVert = generateHatchStrokeSegments(hRot45);
    expect(sVert.length).toBeGreaterThan(5);
    for (const [a, b] of sVert) {
      expect(Math.abs(b.x - a.x)).toBeLessThan(1e-5);
      expect(Math.abs(b.y - a.y)).toBeCloseTo(60, 3);
    }

    // ANSI32 double-line pairs have alternating narrow/wide perpendicular spacings
    const hAnsi32 = createHatchEntity({
      pattern: 'ANSI32',
      scale: 1,
      angleDeg: 45, // vertical lines so x coordinate directly reveals pair spacing!
      loops: [resolved.outerLoop],
    });
    const s32 = generateHatchStrokeSegments(hAnsi32);
    expect(s32.length).toBeGreaterThanOrEqual(16);
    const xs = s32.map(([a]) => a.x).sort((p, q) => p - q);
    const gaps: number[] = [];
    for (let i = 1; i < xs.length; i++) {
      gaps.push(xs[i] - xs[i - 1]);
    }
    const minGap = Math.min(...gaps);
    const maxGap = Math.max(...gaps);
    expect(maxGap / minGap).toBeCloseTo(3, 2); // 3:1 wide-to-narrow steel double-line ratio

    // SOLID returns empty stroke array (rendered via evenodd fill path) and preserves non-cut intent
    const hSolid = createHatchEntity({
      pattern: 'SOLID',
      scale: 1,
      angleDeg: 0,
      loops: [resolved.outerLoop],
    });
    expect(hSolid.solid).toBe(true);
    expect(hSolid.cncIntent).toBe('non-cut');
    expect(generateHatchStrokeSegments(hSolid)).toEqual([]);

    // Bounding box matches square exactly
    const bb = computeHatchBoundingBox(hSolid);
    expect(bb.minX).toBeCloseTo(0, 6);
    expect(bb.minY).toBeCloseTo(0, 6);
    expect(bb.maxX).toBeCloseTo(60, 6);
    expect(bb.maxY).toBeCloseTo(60, 6);
  });

  it('validates scale > 0.05, finite angle, non-empty closed loops, and stays ignored by default OSNAP', () => {
    const square = makeRectPolyline('sq', 0, 0, 50, 50);
    const { outerLoop } = resolveHatchLoopsWithIslands([square], 'sq', false);

    expect(() =>
      createHatchEntity({ pattern: 'ANSI31', scale: HATCH_MIN_SCALE, angleDeg: 0, loops: [outerLoop] })
    ).toThrow(/tỷ lệ/i);
    expect(() =>
      createHatchEntity({ pattern: 'ANSI31', scale: 0, angleDeg: 0, loops: [outerLoop] })
    ).toThrow(/tỷ lệ/i);
    expect(() =>
      createHatchEntity({ pattern: 'ANSI31', scale: 1, angleDeg: Number.NaN, loops: [outerLoop] })
    ).toThrow(/góc xoay/i);
    expect(() =>
      createHatchEntity({ pattern: 'ANSI31', scale: 1, angleDeg: 0, loops: [] })
    ).toThrow(/đường biên/i);

    // Reject open polyline or point outside any closed loop
    const openPoly: PolylineEntity = {
      id: 'open-1',
      type: 'POLYLINE',
      vertices: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 20 },
      ],
      closed: false,
      ...baseStyle,
    };
    expect(() => resolveHatchLoopsWithIslands([openPoly], 'open-1')).toThrow(/biên kín/i);
    expect(() => resolveHatchLoopsWithIslands([square], { x: 99, y: 99 })).toThrow(/vùng kín/i);

    // OSOPTIONS parity: pointSnap ignores HATCH entities by default
    const hatch = createHatchEntity({
      pattern: 'ANSI31',
      scale: 1,
      angleDeg: 0,
      loops: [outerLoop],
    });
    const snapOnHatchCorner = pointSnap(
      { x: 0, y: 0 },
      [asStoreCadEntity(hatch)],
      2,
      ['endpoint', 'midpoint', 'nearest']
    );
    expect(snapOnHatchCorner).toBeNull();
  });
});
