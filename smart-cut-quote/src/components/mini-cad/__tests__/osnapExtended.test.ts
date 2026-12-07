import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CADEntity } from '../../../lib/dxf-editor/types';
import {
  arcToBulge,
  bulgedPolygonSignedAreaAndPerimeter,
  bulgeMidpoint,
  bulgeToArc,
  pointToBulgedSegment,
  sampleBulgedPolyline,
} from '../bulgeGeometry';
import {
  asAnyCadEntity,
  asStoreCadEntity,
  bindCadAuxDocument,
  createDefaultCadAuxDocument,
  getCadAuxDocument,
  inheritCadAuxDocument,
  isExtendedCadEntity,
  isHatchEntity,
  type HatchCadEntity,
  type RayCadEntity,
  type XLineCadEntity,
} from '../cadEntities';
import { pointSnap, pointSnapModes, type PointSnapMode } from '../pointSnap';
import { SnapSettingsDialog, type ExtendedSnapSettings } from '../SnapSettingsDialog';

afterEach(cleanup);

const baseMeta = { layer: '0', color: '#ffffff', visible: true, locked: false };

const makeLine = (
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  extra: Partial<CADEntity> = {}
): CADEntity => ({
  id,
  type: 'LINE',
  start: { x: x1, y: y1 },
  end: { x: x2, y: y2 },
  ...baseMeta,
  ...extra,
} as CADEntity);

const makeCircle = (
  id: string,
  cx: number,
  cy: number,
  radius: number,
  extra: Partial<CADEntity> = {}
): CADEntity => ({
  id,
  type: 'CIRCLE',
  center: { x: cx, y: cy },
  radius,
  ...baseMeta,
  ...extra,
} as CADEntity);

const makeArc = (
  id: string,
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
  extra: Partial<CADEntity> = {}
): CADEntity => ({
  id,
  type: 'ARC',
  center: { x: cx, y: cy },
  radius,
  startAngle,
  endAngle,
  ...baseMeta,
  ...extra,
} as CADEntity);

describe('bulgeGeometry', () => {
  it('converts between bulge and arc parameters accurately for CCW, CW, semicircle, and major arcs', () => {
    expect(arcToBulge(Math.PI)).toBeCloseTo(1, 10);
    expect(arcToBulge(-Math.PI)).toBeCloseTo(-1, 10);
    expect(arcToBulge(Math.PI / 2)).toBeCloseTo(Math.SQRT2 - 1, 10);
    expect(arcToBulge(0)).toBe(0);

    // CCW quarter arc from (10, 0) to (0, 10) around origin (0, 0)
    const qCcw = bulgeToArc({ x: 10, y: 0 }, { x: 0, y: 10 }, Math.SQRT2 - 1)!;
    expect(qCcw).not.toBeNull();
    expect(qCcw.center.x).toBeCloseTo(0, 8);
    expect(qCcw.center.y).toBeCloseTo(0, 8);
    expect(qCcw.radius).toBeCloseTo(10, 8);
    expect(qCcw.ccw).toBe(true);
    expect(qCcw.sweep).toBeCloseTo(Math.PI / 2, 8);

    // CW semicircle from (0, 0) to (20, 0) passes through (10, +10)
    const semiCw = bulgeToArc({ x: 0, y: 0 }, { x: 20, y: 0 }, -1)!;
    expect(semiCw.center.x).toBeCloseTo(10, 8);
    expect(semiCw.center.y).toBeCloseTo(0, 8);
    expect(semiCw.radius).toBeCloseTo(10, 8);
    expect(semiCw.ccw).toBe(false);
    expect(semiCw.sweep).toBeCloseTo(-Math.PI, 8);

    // Straight or degenerate chords return null
    expect(bulgeToArc({ x: 0, y: 0 }, { x: 10, y: 0 }, 0)).toBeNull();
    expect(bulgeToArc({ x: 0, y: 0 }, { x: 10, y: 0 }, 1e-12)).toBeNull();
    expect(bulgeToArc({ x: 5, y: 5 }, { x: 5, y: 5 }, 1)).toBeNull();
  });

  it('computes exact midpoints, polyline sampling, point distances, and analytical area/perimeter', () => {
    // Semicircle from (0, 0) to (10, 0): b = +1 bulges to (5, -5), b = -1 bulges to (5, +5)
    const midCcw = bulgeMidpoint({ x: 0, y: 0 }, { x: 10, y: 0 }, 1);
    expect(midCcw.x).toBeCloseTo(5, 8);
    expect(midCcw.y).toBeCloseTo(-5, 8);
    const midCw = bulgeMidpoint({ x: 0, y: 0 }, { x: 10, y: 0 }, -1);
    expect(midCw.x).toBeCloseTo(5, 8);
    expect(midCw.y).toBeCloseTo(5, 8);

    // Open bulged polyline sampling
    const sampledOpen = sampleBulgedPolyline(
      [
        { x: 0, y: 0, bulge: -1 },
        { x: 10, y: 0 },
      ],
      false,
      16
    );
    expect(sampledOpen).toHaveLength(17);
    expect(sampledOpen[0]).toEqual({ x: 0, y: 0 });
    expect(sampledOpen[8].x).toBeCloseTo(5, 6);
    expect(sampledOpen[8].y).toBeCloseTo(5, 6);
    expect(sampledOpen[16]).toEqual({ x: 10, y: 0 });

    // Point distance to upper CW semicircle from (0,0) to (10,0) around (5,0), r=5
    const projTop = pointToBulgedSegment({ x: 5, y: 8 }, { x: 0, y: 0 }, { x: 10, y: 0 }, -1);
    expect(projTop.point.x).toBeCloseTo(5, 6);
    expect(projTop.point.y).toBeCloseTo(5, 6);
    expect(projTop.distance).toBeCloseTo(3, 6);
    expect(projTop.t).toBeCloseTo(0.5, 6);

    // Point outside arc sweep clamps to closer endpoint
    const projBelow = pointToBulgedSegment({ x: 1, y: -4 }, { x: 0, y: 0 }, { x: 10, y: 0 }, -1);
    expect(projBelow.point).toEqual({ x: 0, y: 0 });
    expect(projBelow.t).toBe(0);

    // Exact CCW circle formed by two semicircle bulges: area = πr², perimeter = 2πr
    const circleMetrics = bulgedPolygonSignedAreaAndPerimeter(
      [
        { x: 10, y: 0, bulge: 1 },
        { x: -10, y: 0, bulge: 1 },
      ],
      true
    );
    expect(circleMetrics.signedArea).toBeCloseTo(Math.PI * 100, 6);
    expect(circleMetrics.area).toBeCloseTo(Math.PI * 100, 6);
    expect(circleMetrics.perimeter).toBeCloseTo(2 * Math.PI * 10, 6);

    // Open polyline reports zero area and exact arc perimeter
    const openMetrics = bulgedPolygonSignedAreaAndPerimeter(
      [
        { x: 0, y: 0, bulge: 1 },
        { x: 10, y: 0 },
      ],
      false
    );
    expect(openMetrics.signedArea).toBe(0);
    expect(openMetrics.area).toBe(0);
    expect(openMetrics.perimeter).toBeCloseTo(Math.PI * 5, 6);
  });
});

describe('cadEntities auxiliary document', () => {
  it('binds and inherits auxiliary document metadata per immutable entity Map snapshot', () => {
    const map1 = new Map<string, CADEntity>();
    const doc1 = getCadAuxDocument(map1);
    expect(doc1.units).toEqual({ unit: 'mm', precision: 2, mirrtext: 0 });

    const custom = {
      ...createDefaultCadAuxDocument(),
      units: { unit: 'inch' as const, precision: 3 as const, mirrtext: 1 as const },
      revision: 1,
    };
    bindCadAuxDocument(map1, custom);
    expect(getCadAuxDocument(map1).units.unit).toBe('inch');

    const map2 = new Map(map1);
    inheritCadAuxDocument(map1, map2);
    expect(getCadAuxDocument(map2)).toBe(custom);

    const hatch: HatchCadEntity = {
      id: 'h1',
      type: 'HATCH',
      pattern: 'ANSI31',
      scale: 1,
      angle: 0,
      loops: [],
      ...baseMeta,
    };
    const stored = asStoreCadEntity(hatch);
    expect(isExtendedCadEntity(stored)).toBe(true);
    expect(isHatchEntity(stored)).toBe(true);
    expect(asAnyCadEntity(stored).type).toBe('HATCH');
  });
});

describe('pointSnap (F-OSNAP-EXTENDED)', () => {
  it('defaults to 8 CSS px aperture for legacy callers and honors explicit 10 CSS px aperture', () => {
    const line = makeLine('l1', 0, 0, 100, 0);
    expect(pointSnap({ x: 0, y: 7.9 }, [line], 1, ['endpoint'])?.point).toEqual({ x: 0, y: 0 });
    expect(pointSnap({ x: 0, y: 8.1 }, [line], 1, ['endpoint'])).toBeNull();
    expect(pointSnap({ x: 0, y: 9.9 }, [line], 1, ['endpoint'], { aperturePx: 10 })?.point).toEqual({
      x: 0,
      y: 0,
    });
    expect(pointSnap({ x: 0, y: 10.1 }, [line], 1, ['endpoint'], { aperturePx: 10 })).toBeNull();
  });

  it('snaps true 2D intersections across LINE, CIRCLE, ARC, bulged POLYLINE, XLINE/RAY and skips parallel/coincident pairs', () => {
    const hLine = makeLine('h', 0, 10, 100, 10);
    const vLine = makeLine('v', 40, 0, 40, 50);
    const hitLL = pointSnap({ x: 42, y: 11 }, [hLine, vLine], 1, ['intersection'], {
      aperturePx: 10,
    });
    expect(hitLL?.type).toBe('intersection');
    expect(hitLL?.point.x).toBeCloseTo(40, 6);
    expect(hitLL?.point.y).toBeCloseTo(10, 6);

    // Parallel & coincident lines emit zero intersections
    const p1 = makeLine('p1', 0, 0, 50, 0);
    const p2 = makeLine('p2', 0, 0, 50, 0);
    const p3 = makeLine('p3', 0, 2, 50, 2);
    expect(pointSnap({ x: 25, y: 0 }, [p1, p2, p3], 1, ['intersection'], { aperturePx: 10 })).toBeNull();

    // Non-intersecting segments whose infinite extensions would cross emit nothing
    const shortA = makeLine('sa', 0, 0, 10, 0);
    const shortB = makeLine('sb', 30, -10, 30, 10);
    expect(
      pointSnap({ x: 30, y: 0 }, [shortA, shortB], 1, ['intersection'], { aperturePx: 10 })
    ).toBeNull();

    // Line x Arc: only intersection within CCW [0, π/2] sweep is emitted
    const arc = makeArc('a1', 0, 0, 20, 0, Math.PI / 2);
    const diag = makeLine('d1', -30, -30, 30, 30);
    const expected = 20 / Math.SQRT2;
    const hitLA = pointSnap({ x: expected + 1, y: expected - 1 }, [arc, diag], 1, ['intersection'], {
      aperturePx: 10,
    });
    expect(hitLA?.type).toBe('intersection');
    expect(hitLA?.point.x).toBeCloseTo(expected, 6);
    expect(hitLA?.point.y).toBeCloseTo(expected, 6);
    // Opposite quadrant (-expected, -expected) is outside the arc sweep
    expect(
      pointSnap({ x: -expected, y: -expected }, [arc, diag], 1, ['intersection'], { aperturePx: 10 })
    ).toBeNull();

    // Circle x Circle (two circles of r=20 centered at (0,0) and (20,0) intersect at (10, ±10√3))
    const c1 = makeCircle('c1', 0, 0, 20);
    const c2 = makeCircle('c2', 20, 0, 20);
    const hitCC = pointSnap({ x: 10, y: 17 }, [c1, c2], 1, ['intersection'], { aperturePx: 10 });
    expect(hitCC?.type).toBe('intersection');
    expect(hitCC?.point.x).toBeCloseTo(10, 6);
    expect(hitCC?.point.y).toBeCloseTo(10 * Math.sqrt(3), 6);

    // Bulged polyline arc segment x XLINE
    const bulgedPoly: CADEntity = {
      id: 'bp',
      type: 'POLYLINE',
      vertices: [
        { x: 0, y: 0, bulge: -1 }, // CW semicircle passing through (10, 10)
        { x: 20, y: 0 },
      ],
      closed: false,
      ...baseMeta,
    };
    const xline: XLineCadEntity = {
      id: 'xl',
      type: 'XLINE',
      origin: { x: 10, y: -50 },
      direction: { x: 0, y: 1 },
      ...baseMeta,
    };
    const hitBP = pointSnap(
      { x: 10.5, y: 9.5 },
      [bulgedPoly, asStoreCadEntity(xline)],
      1,
      ['intersection'],
      { aperturePx: 10 }
    );
    expect(hitBP?.type).toBe('intersection');
    expect(hitBP?.point.x).toBeCloseTo(10, 6);
    expect(hitBP?.point.y).toBeCloseTo(10, 6);
  });

  it('snaps quadrants on circles and filters quadrants strictly to arc sweep (including 0° wrap)', () => {
    const circle = makeCircle('c', 50, 50, 20);
    expect(pointSnap({ x: 71, y: 50 }, [circle], 1, ['quadrant'], { aperturePx: 10 })?.point).toEqual(
      { x: 70, y: 50 }
    );
    expect(pointSnap({ x: 50, y: 71 }, [circle], 1, ['quadrant'], { aperturePx: 10 })?.point).toEqual(
      { x: 50, y: 70 }
    );
    expect(pointSnap({ x: 29, y: 50 }, [circle], 1, ['quadrant'], { aperturePx: 10 })?.point).toEqual(
      { x: 30, y: 50 }
    );
    expect(pointSnap({ x: 50, y: 29 }, [circle], 1, ['quadrant'], { aperturePx: 10 })?.point).toEqual(
      { x: 50, y: 30 }
    );

    // Arc wrapping across 0°: 315° -> 45° includes ONLY 0° quadrant (70, 50)
    const wrapArc = makeArc('a', 50, 50, 20, (7 * Math.PI) / 4, Math.PI / 4);
    expect(pointSnap({ x: 70, y: 50 }, [wrapArc], 1, ['quadrant'], { aperturePx: 10 })?.point).toEqual(
      { x: 70, y: 50 }
    );
    expect(pointSnap({ x: 50, y: 70 }, [wrapArc], 1, ['quadrant'], { aperturePx: 10 })).toBeNull();
    expect(pointSnap({ x: 30, y: 50 }, [wrapArc], 1, ['quadrant'], { aperturePx: 10 })).toBeNull();
    expect(pointSnap({ x: 50, y: 30 }, [wrapArc], 1, ['quadrant'], { aperturePx: 10 })).toBeNull();
  });

  it('snaps perpendicular onto lines, circles, arcs, and rays only when basePoint is supplied and foot is valid', () => {
    const line = makeLine('l', 0, 0, 100, 0);
    // Without basePoint -> null
    expect(pointSnap({ x: 40, y: 1 }, [line], 1, ['perpendicular'], { aperturePx: 10 })).toBeNull();

    // With basePoint (40, 30) -> foot at (40, 0)
    const hitLine = pointSnap({ x: 42, y: 2 }, [line], 1, ['perpendicular'], {
      aperturePx: 10,
      basePoint: { x: 40, y: 30 },
    });
    expect(hitLine?.type).toBe('perpendicular');
    expect(hitLine?.point.x).toBeCloseTo(40, 6);
    expect(hitLine?.point.y).toBeCloseTo(0, 6);

    // BasePoint projecting outside segment [0,1] -> no foot
    expect(
      pointSnap({ x: 110, y: 0 }, [line], 1, ['perpendicular'], {
        aperturePx: 10,
        basePoint: { x: 110, y: 20 },
      })
    ).toBeNull();

    // BasePoint right on the line (dist <= 1e-7) -> skipped
    expect(
      pointSnap({ x: 40, y: 0 }, [line], 1, ['perpendicular'], {
        aperturePx: 10,
        basePoint: { x: 40, y: 0 },
      })
    ).toBeNull();

    // Circle radial perpendicular (near and far feet)
    const circle = makeCircle('c', 0, 0, 20);
    const hitNear = pointSnap({ x: 21, y: 1 }, [circle], 1, ['perpendicular'], {
      aperturePx: 10,
      basePoint: { x: 50, y: 0 },
    });
    expect(hitNear?.point.x).toBeCloseTo(20, 6);
    expect(hitNear?.point.y).toBeCloseTo(0, 6);

    const hitFar = pointSnap({ x: -21, y: 1 }, [circle], 1, ['perpendicular'], {
      aperturePx: 10,
      basePoint: { x: 50, y: 0 },
    });
    expect(hitFar?.point.x).toBeCloseTo(-20, 6);
    expect(hitFar?.point.y).toBeCloseTo(0, 6);

    // Ray perpendicular
    const ray: RayCadEntity = {
      id: 'r1',
      type: 'RAY',
      origin: { x: 10, y: 0 },
      direction: { x: 1, y: 0 },
      ...baseMeta,
    };
    const hitRay = pointSnap({ x: 60, y: 2 }, [asStoreCadEntity(ray)], 1, ['perpendicular'], {
      aperturePx: 10,
      basePoint: { x: 60, y: 25 },
    });
    expect(hitRay?.point).toEqual({ x: 60, y: 0 });
  });

  it('snaps tangent touchpoints from exterior basePoint and rejects interior/on-rim basePoints', () => {
    const circle = makeCircle('c', 0, 0, 10);
    const base = { x: 20, y: 0 }; // d = 20, r = 10 => beta = 60°, T = (5, ±5√3)
    const expectedY = 5 * Math.sqrt(3);

    const t1 = pointSnap({ x: 5, y: expectedY + 1 }, [circle], 1, ['tangent'], {
      aperturePx: 10,
      basePoint: base,
    });
    expect(t1?.type).toBe('tangent');
    expect(t1?.point.x).toBeCloseTo(5, 6);
    expect(t1?.point.y).toBeCloseTo(expectedY, 6);
    // Verify exact tangency orthogonality: (T - C) · (base - T) = 0
    const dot = t1!.point.x * (base.x - t1!.point.x) + t1!.point.y * (base.y - t1!.point.y);
    expect(dot).toBeCloseTo(0, 6);

    // Interior basePoint emits nothing
    expect(
      pointSnap({ x: 10, y: 0 }, [circle], 1, ['tangent'], {
        aperturePx: 10,
        basePoint: { x: 5, y: 0 },
      })
    ).toBeNull();

    // Arc sweep filtering: upper half arc [0, π] allows +5√3 tangent but excludes -5√3 tangent
    const upperArc = makeArc('a', 0, 0, 10, 0, Math.PI);
    expect(
      pointSnap({ x: 5, y: expectedY }, [upperArc], 1, ['tangent'], {
        aperturePx: 10,
        basePoint: base,
      })?.type
    ).toBe('tangent');
    expect(
      pointSnap({ x: 5, y: -expectedY }, [upperArc], 1, ['tangent'], {
        aperturePx: 10,
        basePoint: base,
      })
    ).toBeNull();
  });

  it('triggers center near rim without hijacking quadrant/intersection, and evaluates nearest strictly after all exact modes', () => {
    const circle = makeCircle('c', 100, 100, 20);
    const rim45 = { x: 100 + 20 * Math.SQRT1_2, y: 100 + 20 * Math.SQRT1_2 };

    // Near rim at 45° (away from quadrants) triggers center, and nearest does NOT mask it
    const rimCenter = pointSnap(rim45, [circle], 1, ['center', 'quadrant', 'nearest'], {
      aperturePx: 10,
    });
    expect(rimCenter?.type).toBe('center');
    expect(rimCenter?.point).toEqual({ x: 100, y: 100 });

    // Right on 0° quadrant (120, 100), direct quadrant beats rim-hover center
    const quadWin = pointSnap({ x: 120, y: 100 }, [circle], 1, ['center', 'quadrant'], {
      aperturePx: 10,
    });
    expect(quadWin?.type).toBe('quadrant');
    expect(quadWin?.point).toEqual({ x: 120, y: 100 });

    // Line interior with endpoint 5px away and nearest 0px away: exact endpoint MUST beat nearest
    const line = makeLine('l', 0, 0, 100, 0);
    const exactOverNearest = pointSnap({ x: 5, y: 0 }, [line], 1, ['endpoint', 'nearest'], {
      aperturePx: 10,
    });
    expect(exactOverNearest?.type).toBe('endpoint');
    expect(exactOverNearest?.point).toEqual({ x: 0, y: 0 });

    // Far from exact snaps (30, 2): nearest snaps cleanly to (30, 0)
    const nearestOnly = pointSnap({ x: 30, y: 2 }, [line], 1, ['endpoint', 'nearest'], {
      aperturePx: 10,
    });
    expect(nearestOnly?.type).toBe('nearest');
    expect(nearestOnly?.point.x).toBeCloseTo(30, 6);
    expect(nearestOnly?.point.y).toBeCloseTo(0, 6);
  });

  it('enforces <0.25 px tie-breaking by mode priority and entity order, snaps bulged midpoint, and skips hidden/HATCH entities', () => {
    // Endpoint at (10.1, 0) vs Quadrant at (10, 0): cursor at (10, 0) has diff 0.1 < 0.25 px -> endpoint wins
    const circle = makeCircle('c', 0, 0, 10);
    const lineClose = makeLine('l1', 10.1, 0, 30, 0);
    const tieMode = pointSnap({ x: 10, y: 0 }, [circle, lineClose], 1, ['quadrant', 'endpoint'], {
      aperturePx: 10,
    });
    expect(tieMode?.type).toBe('endpoint');
    expect(tieMode?.entityId).toBe('l1');

    // Beyond 0.25 px (0.5 px away): closer quadrant wins over farther endpoint
    const lineFarther = makeLine('l2', 10.5, 0, 30, 0);
    const distWin = pointSnap({ x: 10, y: 0 }, [circle, lineFarther], 1, ['quadrant', 'endpoint'], {
      aperturePx: 10,
    });
    expect(distWin?.type).toBe('quadrant');
    expect(distWin?.entityId).toBe('c');

    // Exact same endpoint on two lines -> earlier entity draw order wins
    const e1 = makeLine('first', 10, 10, 40, 10);
    const e2 = makeLine('second', 10, 10, 10, 40);
    expect(pointSnap({ x: 10, y: 10 }, [e1, e2], 1, ['endpoint'])?.entityId).toBe('first');

    // Bulged polyline midpoint snaps to arc midpoint (5, +5), not chord midpoint (5, 0)
    const bulged: CADEntity = {
      id: 'bpoly',
      type: 'POLYLINE',
      vertices: [
        { x: 0, y: 0, bulge: -1 },
        { x: 10, y: 0 },
      ],
      closed: false,
      ...baseMeta,
    };
    const bulgedMid = pointSnap({ x: 5, y: 5.5 }, [bulged], 1, ['midpoint'], { aperturePx: 10 });
    expect(bulgedMid?.type).toBe('midpoint');
    expect(bulgedMid?.point.x).toBeCloseTo(5, 6);
    expect(bulgedMid?.point.y).toBeCloseTo(5, 6);

    // Locked entities remain snappable; hidden entities and HATCH entities are ignored by default
    const lockedLine = makeLine('locked', 50, 50, 80, 50, { locked: true });
    const hiddenLine = makeLine('hidden', 50, 50, 50, 80, { visible: false });
    const hatch: HatchCadEntity = {
      id: 'hatch1',
      type: 'HATCH',
      pattern: 'SOLID',
      scale: 1,
      angle: 0,
      loops: [{ vertices: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], closed: true }],
      ...baseMeta,
    };
    expect(
      pointSnap({ x: 50, y: 50 }, [hiddenLine, asStoreCadEntity(hatch), lockedLine], 1, ['endpoint'])
        ?.entityId
    ).toBe('locked');
    expect(pointSnap({ x: 0, y: 0 }, [asStoreCadEntity(hatch)], 1, ['endpoint', 'nearest'])).toBeNull();
  });
});

describe('SnapSettingsDialog', () => {
  it('supports all 8 modes, Select All / Clear All, extended settings, and Endpoint->Apply focus trap', () => {
    const onApply = vi.fn();
    const onApplyExtended = vi.fn<(settings: ExtendedSnapSettings) => void>();
    const onClose = vi.fn();

    render(
      createElement(SnapSettingsDialog, {
        modes: ['endpoint', 'midpoint'],
        onApply,
        onClose,
        snapEnabled: true,
        otrackEnabled: false,
        polarEnabled: true,
        polarAngle: 45,
        dynHudEnabled: true,
        snapOverride: null,
        onApplyExtended,
      })
    );

    // Endpoint MUST be first focused element, Shift+Tab wraps directly to Apply
    const endpointBox = screen.getByRole('checkbox', { name: 'Endpoint' });
    const applyBtn = screen.getByRole('button', { name: 'Apply' });
    expect(endpointBox).toHaveFocus();
    fireEvent.keyDown(endpointBox, { key: 'Tab', shiftKey: true });
    expect(applyBtn).toHaveFocus();
    fireEvent.keyDown(applyBtn, { key: 'Tab' });
    expect(endpointBox).toHaveFocus();

    // Select All enables all 8 modes; Clear All clears all 8
    fireEvent.click(screen.getByRole('button', { name: 'Select All' }));
    for (const mode of pointSnapModes) {
      const label = mode[0].toUpperCase() + mode.slice(1);
      expect(screen.getByRole('checkbox', { name: label })).toBeChecked();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Clear All' }));
    expect(screen.getByText(/Không có running snap mode/)).toBeInTheDocument();

    // Stage specific modes & extended settings, then Apply
    fireEvent.click(screen.getByRole('checkbox', { name: 'Intersection' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tangent' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Object Snap Tracking On (F11)' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Polar increment angle' }), {
      target: { value: '30' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'One-Shot Next Point' }), {
      target: { value: 'perpendicular' },
    });

    fireEvent.click(applyBtn);
    expect(onApply).toHaveBeenCalledWith(['intersection', 'tangent'] as PointSnapMode[]);
    expect(onApplyExtended).toHaveBeenCalledWith({
      modes: ['intersection', 'tangent'],
      snapEnabled: true,
      otrackEnabled: true,
      polarEnabled: true,
      polarAngle: 30,
      dynHudEnabled: true,
      snapOverride: 'perpendicular',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
