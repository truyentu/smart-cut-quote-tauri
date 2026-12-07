import { describe, expect, it } from 'vitest';
import {
  acquireOrToggleOtrackPoint,
  getOtrackAxisAnglesDeg,
  getOtrackRayAnglesDeg,
  solveOtrackAndPolar,
  solvePolarTracking,
} from '../otrackPolar';

describe('acquireOrToggleOtrackPoint', () => {
  it('acquires up to 2 points with FIFO eviction and toggles off within 8 CSS px scaled by zoom', () => {
    let pts = acquireOrToggleOtrackPoint([], { x: 10, y: 10 }, 1);
    expect(pts).toEqual([{ x: 10, y: 10 }]);

    pts = acquireOrToggleOtrackPoint(pts, { x: 50, y: 10 }, 1);
    expect(pts).toEqual([
      { x: 10, y: 10 },
      { x: 50, y: 10 },
    ]);

    // 3rd distinct point evicts oldest (FIFO)
    pts = acquireOrToggleOtrackPoint(pts, { x: 50, y: 60 }, 1);
    expect(pts).toEqual([
      { x: 50, y: 10 },
      { x: 50, y: 60 },
    ]);

    // Re-acquiring within 8 CSS px removes existing point (at zoom=2, 3.9 mm = 7.8 px <= 8 px)
    pts = acquireOrToggleOtrackPoint(pts, { x: 53.9, y: 10 }, 2);
    expect(pts).toEqual([{ x: 50, y: 60 }]);

    // At zoom=2, 4.1 mm = 8.2 px > 8 px -> treated as distinct new point
    pts = acquireOrToggleOtrackPoint(pts, { x: 54.1, y: 60 }, 2);
    expect(pts).toHaveLength(2);
  });
});

describe('getOtrackAxisAnglesDeg / getOtrackRayAnglesDeg', () => {
  it('returns orthogonal axes when Polar is OFF and adds Polar increment angles when Polar is ON', () => {
    expect(getOtrackRayAnglesDeg(false, 30)).toEqual([0, 90, 180, 270]);
    expect(getOtrackAxisAnglesDeg(true, 90)).toEqual([0, 90]);
    expect(getOtrackAxisAnglesDeg(true, 45)).toEqual([0, 45, 90, 135]);
    expect(getOtrackAxisAnglesDeg(true, 30)).toEqual([0, 30, 60, 90, 120, 150]);
    expect(getOtrackAxisAnglesDeg(true, 15)).toHaveLength(12);
    expect(getOtrackRayAnglesDeg(true, 45)).toEqual([0, 45, 90, 135, 180, 225, 270, 315]);
  });
});

describe('solveOtrackAndPolar', () => {
  it('snaps to two-ray virtual Tracking Intersection within 10 CSS px and formats tooltip', () => {
    const p1 = { x: 10, y: 20 };
    const p2 = { x: 60, y: 80 };
    // Virtual orthogonal intersection at (60, 20) (horizontal from p1, vertical from p2)
    const hit = solveOtrackAndPolar({
      cursor: { x: 65, y: 25 }, // hypot(5, 5) = 7.07 px <= 10 px
      zoom: 1,
      basePoint: { x: 0, y: 0 },
      otrackEnabled: true,
      otrackPoints: [p1, p2],
      polarEnabled: false,
      polarAngle: 90,
    });
    expect(hit).not.toBeNull();
    expect(hit!.kind).toBe('otrack-intersection');
    expect(hit!.point.x).toBeCloseTo(60, 6);
    expect(hit!.point.y).toBeCloseTo(20, 6);
    expect(hit!.rays).toHaveLength(2);
    expect(hit!.tooltip).toBe('Tracking Intersection: 60, 20');

    // Beyond 10 CSS px from intersection and beyond 8 CSS px from either ray -> null
    const miss = solveOtrackAndPolar({
      cursor: { x: 70, y: 30 }, // hypot(10, 10) = 14.14 px > 10 px, perp to both rays = 10 px > 8 px
      zoom: 1,
      basePoint: null,
      otrackEnabled: true,
      otrackPoints: [p1, p2],
      polarEnabled: false,
      polarAngle: 90,
    });
    expect(miss).toBeNull();
  });

  it('supports oblique two-ray OTRACK intersections when Polar is enabled', () => {
    // p1 = (0, 0) with 45° ray y = x; p2 = (40, 0) with 90° vertical ray x = 40 -> intersection (40, 40)
    const hit = solveOtrackAndPolar({
      cursor: { x: 42, y: 38 },
      zoom: 1,
      basePoint: null,
      otrackEnabled: true,
      otrackPoints: [
        { x: 0, y: 0 },
        { x: 40, y: 0 },
      ],
      polarEnabled: true,
      polarAngle: 45,
    });
    expect(hit?.kind).toBe('otrack-intersection');
    expect(hit?.point.x).toBeCloseTo(40, 6);
    expect(hit?.point.y).toBeCloseTo(40, 6);
    expect(hit?.tooltip).toBe('Tracking Intersection: 40, 40');
  });

  it('projects onto single OTRACK alignment ray within 8 CSS px with accurate directional angle', () => {
    const origin = { x: 30, y: 40 };
    // 7.9 px above horizontal ray y = 40, to the left of origin -> 180° ray
    const hitLeft = solveOtrackAndPolar({
      cursor: { x: -10, y: 47.9 },
      zoom: 1,
      basePoint: null,
      otrackEnabled: true,
      otrackPoints: [origin],
      polarEnabled: false,
      polarAngle: 90,
    });
    expect(hitLeft?.kind).toBe('otrack-ray');
    expect(hitLeft?.point.x).toBeCloseTo(-10, 6);
    expect(hitLeft?.point.y).toBeCloseTo(40, 6);
    expect(hitLeft?.rayAngleDeg).toBe(180);

    // 8.1 px off ray -> miss
    const missRay = solveOtrackAndPolar({
      cursor: { x: -10, y: 48.1 },
      zoom: 1,
      basePoint: null,
      otrackEnabled: true,
      otrackPoints: [origin],
      polarEnabled: false,
      polarAngle: 90,
    });
    expect(missRay).toBeNull();
  });

  it('captures Polar Tracking rays within ±4° for 90°, 45°, 30°, and 15° increments and handles 0°/360° wrap', () => {
    const base = { x: 10, y: 10 };
    const dist = 50;

    // 30° Polar increment: cursor at 33.5° (diff = 3.5° <= 4°) captures 30° ray
    const rad335 = (33.5 * Math.PI) / 180;
    const hit30 = solvePolarTracking(
      { x: base.x + dist * Math.cos(rad335), y: base.y + dist * Math.sin(rad335) },
      base,
      30
    );
    expect(hit30?.kind).toBe('polar');
    expect(hit30?.rayAngleDeg).toBe(30);
    expect(hit30?.tooltip).toMatch(/^Polar: .+ < 30°$/);
    expect(Math.atan2(hit30!.point.y - base.y, hit30!.point.x - base.x) * (180 / Math.PI)).toBeCloseTo(
      30,
      6
    );

    // 34.5° (diff = 4.5° > 4°) misses 30° ray
    const rad345 = (34.5 * Math.PI) / 180;
    expect(
      solvePolarTracking(
        { x: base.x + dist * Math.cos(rad345), y: base.y + dist * Math.sin(rad345) },
        base,
        30
      )
    ).toBeNull();

    // 15° increment: cursor at 104° captures 105°
    const rad104 = (104 * Math.PI) / 180;
    const hit15 = solvePolarTracking(
      { x: base.x + dist * Math.cos(rad104), y: base.y + dist * Math.sin(rad104) },
      base,
      15
    );
    expect(hit15?.rayAngleDeg).toBe(105);

    // Wrap-around across 360° -> 0°: cursor at 357° captures 0° ray exactly
    const rad357 = (357 * Math.PI) / 180;
    const hitWrap = solvePolarTracking(
      { x: base.x + dist * Math.cos(rad357), y: base.y + dist * Math.sin(rad357) },
      base,
      45
    );
    expect(hitWrap?.rayAngleDeg).toBe(0);
    expect(hitWrap?.point.y).toBeCloseTo(base.y, 8);

    // Radial distance <= 1e-7 mm is rejected
    expect(solvePolarTracking({ x: base.x + 1e-8, y: base.y }, base, 90)).toBeNull();
  });

  it('suppresses Polar when Ortho is active and gives OTRACK precedence over Polar', () => {
    const base = { x: 0, y: 0 };
    const rad30 = (30 * Math.PI) / 180;
    const cursor30 = { x: 50 * Math.cos(rad30), y: 50 * Math.sin(rad30) };

    // Ortho ON suppresses Polar
    const suppressed = solveOtrackAndPolar({
      cursor: cursor30,
      zoom: 1,
      basePoint: base,
      otrackEnabled: false,
      otrackPoints: [],
      polarEnabled: true,
      polarAngle: 30,
      orthoEnabled: true,
    });
    expect(suppressed).toBeNull();

    // OTRACK ray beats Polar when both could apply
    const otrackWins = solveOtrackAndPolar({
      cursor: { x: 50, y: 1 }, // on 0° Polar from (0,0) AND within 1px of vertical ray from (50, 40)
      zoom: 1,
      basePoint: base,
      otrackEnabled: true,
      otrackPoints: [{ x: 50, y: 40 }],
      polarEnabled: true,
      polarAngle: 90,
    });
    expect(otrackWins?.kind).toBe('otrack-ray');
    expect(otrackWins?.point).toEqual({ x: 50, y: 1 });
  });
});
