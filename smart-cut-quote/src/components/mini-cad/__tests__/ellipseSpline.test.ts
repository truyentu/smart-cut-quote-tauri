import { describe, expect, it } from 'vitest';
import type { Point2D } from '../../../lib/dxf-editor/types';
import type { SplineCadEntity } from '../cadEntities';
import {
  ELLIPSE_MIN_RATIO,
  createCubicSpline,
  createEllipseFromAxisEnd,
  createNormalizedEllipse,
  ellipseBoundingBox,
  ellipseEndpoints,
  ellipseQuadrantPoints,
  ellipseRadii,
  ellipseSweep,
  evaluateEllipsePoint,
  intersectLineWithEllipse,
  intersectLineWithSpline,
  isFullEllipse,
  pointToEllipseDistance,
  pointToSplineDistance,
  sampleEllipsePoints,
  sampleSplinePoints,
  splineBoundingBox,
  splineEndpoints,
  splinePreviewPolygon,
} from '../ellipseSplineGeometry';

const style = {
  layer: 'CUT',
  color: '#a4e7c2',
  lineType: 'Continuous',
  lineWeight: '0.25',
};

const dist = (a: Point2D, b: Point2D) => Math.hypot(a.x - b.x, a.y - b.y);

describe('F-ELLIPSE-ANALYTIC (ellipseSplineGeometry)', () => {
  it('creates an axis-aligned and rotated full ellipse when r1 >= r2', () => {
    const el = createNormalizedEllipse({
      id: 'el-1',
      center: { x: 10, y: 20 },
      axis1EndpointOrLen: 40,
      axis2Len: 15,
      rotationDeg: 30,
      ...style,
    });

    expect(el.id).toBe('el-1');
    expect(el.type).toBe('ELLIPSE');
    expect(el.cncIntent).toBe('cut');
    expect(isFullEllipse(el)).toBe(true);
    expect(el.startParam).toBe(0);
    expect(el.endParam).toBeCloseTo(2 * Math.PI, 12);
    expect(el.ratio).toBeCloseTo(15 / 40, 12);

    const { a, b, rotation } = ellipseRadii(el);
    expect(a).toBeCloseTo(40, 10);
    expect(b).toBeCloseTo(15, 10);
    expect(rotation).toBeCloseTo(Math.PI / 6, 10);
    expect(ellipseEndpoints(el)).toBeNull();
  });

  it('normalizes r2 > r1 by rotating majorAxis +90 deg CCW so ratio <= 1 and preserves exact geometry', () => {
    const rotDeg = 25;
    const rotRad = (rotDeg * Math.PI) / 180;
    const r1 = 12;
    const r2 = 36;
    const cx = 5;
    const cy = -8;

    const el = createNormalizedEllipse({
      center: { x: cx, y: cy },
      axis1EndpointOrLen: r1,
      axis2Len: r2,
      rotationDeg: rotDeg,
      ...style,
    });

    // Major axis length must be max(r1, r2) = 36, ratio = 12/36 = 1/3 <= 1.
    const { a, b, rotation } = ellipseRadii(el);
    expect(a).toBeCloseTo(36, 10);
    expect(b).toBeCloseTo(12, 10);
    expect(el.ratio).toBeCloseTo(1 / 3, 12);
    expect(el.ratio).toBeLessThanOrEqual(1);
    expect(el.ratio).toBeGreaterThan(ELLIPSE_MIN_RATIO);
    expect(rotation).toBeCloseTo(rotRad + Math.PI / 2, 10);

    // Every point on the normalized ellipse must match the original unswapped ellipse curve.
    const ux = Math.cos(rotRad);
    const uy = Math.sin(rotRad);
    const vx = -uy;
    const vy = ux;
    for (let k = 0; k < 16; k++) {
      const tOrig = (2 * Math.PI * k) / 16;
      const origPt: Point2D = {
        x: cx + r1 * Math.cos(tOrig) * ux + r2 * Math.sin(tOrig) * vx,
        y: cy + r1 * Math.cos(tOrig) * uy + r2 * Math.sin(tOrig) * vy,
      };
      const normPt = evaluateEllipsePoint(el, tOrig - Math.PI / 2);
      expect(dist(origPt, normPt)).toBeLessThan(1e-9);
    }
  });

  it('shifts startParam/endParam by -pi/2 when r2 > r1 on an elliptical arc so the arc stays identical', () => {
    // 240-degree elliptical arc with vertical major axis specified as r2 > r1.
    const r1 = 10;
    const r2 = 30;
    const origStart = 0;
    const origEnd = (4 * Math.PI) / 3; // 240°

    const arc = createNormalizedEllipse({
      center: { x: 20, y: 10 },
      axis1EndpointOrLen: r1,
      axis2Len: r2,
      rotationDeg: 0,
      startParam: origStart,
      endParam: origEnd,
      ...style,
    });

    expect(isFullEllipse(arc)).toBe(false);
    expect(arc.ratio).toBeCloseTo(1 / 3, 12);
    expect(ellipseSweep(arc)).toBeCloseTo((4 * Math.PI) / 3, 10);
    expect(arc.majorAxis.x).toBeCloseTo(0, 12);
    expect(arc.majorAxis.y).toBeCloseTo(30, 12);

    const endpoints = ellipseEndpoints(arc);
    expect(endpoints).not.toBeNull();
    // Original P(0) = (20 + 10, 10) = (30, 10)
    expect(endpoints![0].x).toBeCloseTo(30, 9);
    expect(endpoints![0].y).toBeCloseTo(10, 9);
    // Original P(4pi/3) = (20 + 10*(-0.5), 10 + 30*(-sqrt(3)/2)) = (15, 10 - 15*sqrt(3))
    expect(endpoints![1].x).toBeCloseTo(15, 9);
    expect(endpoints![1].y).toBeCloseTo(10 - 15 * Math.sqrt(3), 9);

    // Mid-arc check at original t = pi/2 -> (20, 40)
    const mid = evaluateEllipsePoint(arc, arc.startParam + Math.PI / 2);
    expect(mid.x).toBeCloseTo(20, 9);
    expect(mid.y).toBeCloseTo(40, 9);

    // Quadrant points on the 240° arc should be 3: (30,10), (20,40), (10,10), NOT (20,-20).
    const quads = ellipseQuadrantPoints(arc);
    expect(quads).toHaveLength(3);
    expect(quads.some((q) => dist(q, { x: 30, y: 10 }) < 1e-8)).toBe(true);
    expect(quads.some((q) => dist(q, { x: 20, y: 40 }) < 1e-8)).toBe(true);
    expect(quads.some((q) => dist(q, { x: 10, y: 10 }) < 1e-8)).toBe(true);
    expect(quads.some((q) => dist(q, { x: 20, y: -20 }) < 1e-4)).toBe(false);
  });

  it('supports Point2D axis1 endpoint and createEllipseFromAxisEnd (including axis swap)', () => {
    const byEndpoint = createNormalizedEllipse({
      center: { x: 0, y: 0 },
      axis1EndpointOrLen: { x: 30, y: 40 }, // r1 = 50
      axis2Len: 25,
      ...style,
    });
    expect(ellipseRadii(byEndpoint).a).toBeCloseTo(50, 10);
    expect(byEndpoint.ratio).toBeCloseTo(0.5, 10);

    // Axis-End mode where otherAxisRadius > half-span of axisEnd1..axisEnd2.
    const p1 = { x: 0, y: 0 };
    const p2 = { x: 20, y: 0 }; // r1 = 10, center = (10, 0)
    const fromAxisEnd = createEllipseFromAxisEnd(p1, p2, 25, style);
    expect(fromAxisEnd.center).toEqual({ x: 10, y: 0 });
    expect(ellipseRadii(fromAxisEnd).a).toBeCloseTo(25, 10);
    expect(fromAxisEnd.ratio).toBeCloseTo(10 / 25, 10);

    // Both original axis endpoints must lie exactly on the ellipse.
    expect(pointToEllipseDistance(p1, fromAxisEnd).distance).toBeLessThan(1e-9);
    expect(pointToEllipseDistance(p2, fromAxisEnd).distance).toBeLessThan(1e-9);
  });

  it('rejects invalid radii, degenerate ratio <= 1e-4, zero-sweep arcs, and out-of-bounds coordinates', () => {
    expect(() =>
      createNormalizedEllipse({
        center: { x: 0, y: 0 },
        axis1EndpointOrLen: 1e-8,
        axis2Len: 10,
        ...style,
      })
    ).toThrow();

    expect(() =>
      createNormalizedEllipse({
        center: { x: 0, y: 0 },
        axis1EndpointOrLen: 10000,
        axis2Len: 0.5, // ratio = 5e-5 <= 1e-4
        ...style,
      })
    ).toThrow();

    expect(() =>
      createNormalizedEllipse({
        center: { x: 1e6 + 1, y: 0 },
        axis1EndpointOrLen: 10,
        axis2Len: 5,
        ...style,
      })
    ).toThrow();

    expect(() =>
      createNormalizedEllipse({
        center: { x: 0, y: 0 },
        axis1EndpointOrLen: 20,
        axis2Len: 10,
        startParam: 1.2,
        endParam: 1.2,
        ...style,
      })
    ).toThrow();

    expect(() => createEllipseFromAxisEnd({ x: 5, y: 5 }, { x: 5, y: 5 }, 10, style)).toThrow();
  });

  it('samples full ellipses seamlessly, computes exact quadrants and analytical bounding boxes', () => {
    const el = createNormalizedEllipse({
      center: { x: 15, y: -5 },
      axis1EndpointOrLen: 20,
      axis2Len: 10,
      rotationDeg: 45,
      ...style,
    });

    const pts = sampleEllipsePoints(el, 72);
    expect(pts).toHaveLength(73);
    expect(dist(pts[0], pts[72])).toBe(0);

    const quads = ellipseQuadrantPoints(el);
    expect(quads).toHaveLength(4);
    for (const q of quads) {
      expect(pointToEllipseDistance(q, el).distance).toBeLessThan(1e-9);
    }

    const bbox = ellipseBoundingBox(el);
    // For a=20, b=10 at 45°: halfW = halfH = sqrt((20*cos45)^2 + (10*sin45)^2) = sqrt(200 + 50) = sqrt(250).
    const expectedHalf = Math.sqrt(250);
    expect(bbox.minX).toBeCloseTo(15 - expectedHalf, 9);
    expect(bbox.maxX).toBeCloseTo(15 + expectedHalf, 9);
    expect(bbox.minY).toBeCloseTo(-5 - expectedHalf, 9);
    expect(bbox.maxY).toBeCloseTo(-5 + expectedHalf, 9);
  });

  it('computes accurate pointToEllipseDistance outside, on-curve, inside the evolute, and on arcs', () => {
    const el = createNormalizedEllipse({
      center: { x: 0, y: 0 },
      axis1EndpointOrLen: 40,
      axis2Len: 10,
      rotationDeg: 0,
      ...style,
    });

    // Point on ellipse
    const onCurve = evaluateEllipsePoint(el, 0.7);
    const projOn = pointToEllipseDistance(onCurve, el);
    expect(projOn.distance).toBeLessThan(1e-9);
    expect(dist(projOn.point, onCurve)).toBeLessThan(1e-9);

    // Point outside along +Y axis
    const projTop = pointToEllipseDistance({ x: 0, y: 25 }, el);
    expect(projTop.distance).toBeCloseTo(15, 9);
    expect(projTop.point.x).toBeCloseTo(0, 9);
    expect(projTop.point.y).toBeCloseTo(10, 9);

    // Point inside the evolute on major axis (x = 5, y = 0): closest point is NOT at (40,0) and NOT at (0,10)!
    // Exact closest point for (lx, 0) with |lx| < (a^2 - b^2)/a = 37.5 is x = a^2 * lx / (a^2 - b^2) = 1600*5/1500 = 16/3.
    const projEvolute = pointToEllipseDistance({ x: 5, y: 0 }, el);
    const exactX = (40 * 40 * 5) / (40 * 40 - 10 * 10);
    const exactY = 10 * Math.sqrt(1 - (exactX / 40) ** 2);
    const expectedDist = Math.hypot(exactX - 5, exactY);
    expect(projEvolute.distance).toBeCloseTo(expectedDist, 8);
    expect(projEvolute.point.x).toBeCloseTo(exactX, 7);
    expect(Math.abs(projEvolute.point.y)).toBeCloseTo(exactY, 7);

    // Elliptical arc: query near the missing bottom half should clamp to the nearer arc endpoint.
    const topHalfArc = createNormalizedEllipse({
      center: { x: 0, y: 0 },
      axis1EndpointOrLen: 20,
      axis2Len: 10,
      startParam: 0,
      endParam: Math.PI,
      ...style,
    });
    const projNearMissing = pointToEllipseDistance({ x: 18, y: -5 }, topHalfArc);
    expect(projNearMissing.point.x).toBeCloseTo(20, 8);
    expect(projNearMissing.point.y).toBeCloseTo(0, 8);
    expect(projNearMissing.distance).toBeCloseTo(Math.hypot(2, 5), 8);
  });

  it('computes exact analytical line-ellipse intersections for full ellipses and elliptical arcs', () => {
    const el = createNormalizedEllipse({
      center: { x: 10, y: 5 },
      axis1EndpointOrLen: 20,
      axis2Len: 10,
      rotationDeg: 0,
      ...style,
    });

    // Horizontal line through center hits (30, 5) and (-10, 5).
    const hits = intersectLineWithEllipse({ x: -100, y: 5 }, { x: 1, y: 0 }, el);
    expect(hits).toHaveLength(2);
    expect(hits[0].point.x).toBeCloseTo(-10, 9);
    expect(hits[1].point.x).toBeCloseTo(30, 9);

    // Tangent line y = 15 hits once at (10, 15).
    const tangent = intersectLineWithEllipse({ x: 0, y: 15 }, { x: 1, y: 0 }, el);
    expect(tangent).toHaveLength(1);
    expect(tangent[0].point.x).toBeCloseTo(10, 8);
    expect(tangent[0].point.y).toBeCloseTo(15, 8);

    // Top-half arc with vertical line x = 10 should only hit (10, 15), not (10, -5).
    const arc = createNormalizedEllipse({
      center: { x: 10, y: 5 },
      axis1EndpointOrLen: 20,
      axis2Len: 10,
      startParam: 0,
      endParam: Math.PI,
      ...style,
    });
    const arcHits = intersectLineWithEllipse({ x: 10, y: -50 }, { x: 0, y: 1 }, arc);
    expect(arcHits).toHaveLength(1);
    expect(arcHits[0].point.x).toBeCloseTo(10, 9);
    expect(arcHits[0].point.y).toBeCloseTo(15, 9);
  });
});

describe('F-SPLINE-FIT-CV (ellipseSplineGeometry)', () => {
  it('creates an open Fit spline (degree 3) with valid controlPoints/knots passing EXACTLY through all fitPoints', () => {
    const fitPts: Point2D[] = [
      { x: 0, y: 0 },
      { x: 15, y: 20 },
      { x: 45, y: -10 },
      { x: 80, y: 15 },
      { x: 100, y: 0 },
    ];

    const spline = createCubicSpline({
      id: 'spl-fit-open',
      points: fitPts,
      method: 'fit',
      closed: false,
      ...style,
    });

    expect(spline.id).toBe('spl-fit-open');
    expect(spline.type).toBe('SPLINE');
    expect(spline.degree).toBe(3);
    expect(spline.closed).toBe(false);
    expect(spline.fitPoints).toEqual(fitPts);
    expect(spline.controlPoints.length).toBe(fitPts.length + 2);
    expect(spline.knots?.length).toBe(spline.controlPoints.length + 4);

    const sampled = sampleSplinePoints(spline, 20);
    // 4 spans * 20 segments + 1 endpoint = 81 points.
    expect(sampled).toHaveLength(81);

    // Every fit point must be hit EXACTLY at span boundaries and with ~0 distance!
    for (let k = 0; k < fitPts.length; k++) {
      expect(dist(sampled[k * 20], fitPts[k])).toBeLessThan(1e-9);
      expect(pointToSplineDistance(fitPts[k], spline).distance).toBeLessThan(1e-8);
    }

    const eps = splineEndpoints(spline);
    expect(eps).not.toBeNull();
    expect(dist(eps![0], fitPts[0])).toBeLessThan(1e-9);
    expect(dist(eps![1], fitPts[fitPts.length - 1])).toBeLessThan(1e-9);
    expect(splinePreviewPolygon(spline)).toEqual(fitPts);
  });

  it('creates a closed Fit spline passing EXACTLY through all fitPoints and closing smoothly', () => {
    const fitPts: Point2D[] = [
      { x: 0, y: 0 },
      { x: 40, y: 5 },
      { x: 35, y: 35 },
      { x: -5, y: 30 },
    ];

    const spline = createCubicSpline({
      points: fitPts,
      method: 'fit',
      closed: true,
      ...style,
    });

    expect(spline.degree).toBe(3);
    expect(spline.closed).toBe(true);
    expect(spline.fitPoints).toEqual(fitPts);
    expect(spline.controlPoints).toHaveLength(fitPts.length);
    expect(splineEndpoints(spline)).toBeNull();

    const sampled = sampleSplinePoints(spline, 16);
    expect(sampled).toHaveLength(fitPts.length * 16 + 1);
    expect(dist(sampled[0], sampled[sampled.length - 1])).toBe(0);

    for (let k = 0; k < fitPts.length; k++) {
      expect(dist(sampled[k * 16], fitPts[k])).toBeLessThan(1e-9);
      expect(pointToSplineDistance(fitPts[k], spline).distance).toBeLessThan(1e-8);
    }
  });

  it('handles 3-point open Fit spline and collinear Fit points smoothly without NaN', () => {
    const tri = createCubicSpline({
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 12 },
        { x: 20, y: 0 },
      ],
      method: 'fit',
      closed: false,
      ...style,
    });
    const sampledTri = sampleSplinePoints(tri, 12);
    expect(dist(sampledTri[0], { x: 0, y: 0 })).toBeLessThan(1e-9);
    expect(dist(sampledTri[12], { x: 10, y: 12 })).toBeLessThan(1e-9);
    expect(dist(sampledTri[24], { x: 20, y: 0 })).toBeLessThan(1e-9);

    const collinear = createCubicSpline({
      points: [
        { x: 0, y: 5 },
        { x: 25, y: 5 },
        { x: 60, y: 5 },
      ],
      method: 'fit',
      closed: false,
      ...style,
    });
    const sampledLine = sampleSplinePoints(collinear, 10);
    for (const p of sampledLine) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(p.y).toBeCloseTo(5, 9);
    }
  });

  it('creates open and closed CV cubic B-splines matching exact Bezier / periodic B-spline evaluation', () => {
    // 4 control points open clamped cubic B-spline === exact cubic Bezier!
    const cvs: Point2D[] = [
      { x: 0, y: 0 },
      { x: 0, y: 30 },
      { x: 40, y: 30 },
      { x: 40, y: 0 },
    ];
    const openCv = createCubicSpline({
      points: cvs,
      method: 'cv',
      closed: false,
      ...style,
    });

    expect(openCv.fitPoints).toBeUndefined();
    expect(openCv.controlPoints).toEqual(cvs);
    expect(openCv.knots).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);

    const pts = sampleSplinePoints(openCv, 20);
    expect(pts).toHaveLength(21);
    expect(dist(pts[0], cvs[0])).toBeLessThan(1e-12);
    expect(dist(pts[20], cvs[3])).toBeLessThan(1e-12);
    // Exact cubic Bezier at t = 0.5: (1/8)P0 + (3/8)P1 + (3/8)P2 + (1/8)P3 = (20, 22.5)
    expect(pts[10].x).toBeCloseTo(20, 9);
    expect(pts[10].y).toBeCloseTo(22.5, 9);

    // 3-point open CV spline (effective quadratic Bezier)
    const cv3 = createCubicSpline({
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 20 },
        { x: 20, y: 0 },
      ],
      method: 'cv',
      closed: false,
      ...style,
    });
    const pts3 = sampleSplinePoints(cv3, 10);
    expect(pts3[5].x).toBeCloseTo(10, 9);
    expect(pts3[5].y).toBeCloseTo(10, 9);

    // Closed CV spline (periodic uniform cubic B-spline)
    const closedCv = createCubicSpline({
      points: [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
        { x: 30, y: 30 },
        { x: 0, y: 30 },
      ],
      method: 'cv',
      closed: true,
      ...style,
    });
    const closedPts = sampleSplinePoints(closedCv, 12);
    expect(closedPts).toHaveLength(49);
    expect(dist(closedPts[0], closedPts[48])).toBe(0);
    // At span 0, s=0: (P3 + 4*P0 + P1)/6 = ((0,30) + (0,0) + (30,0))/6 = (5, 5)
    expect(closedPts[0].x).toBeCloseTo(5, 9);
    expect(closedPts[0].y).toBeCloseTo(5, 9);
  });

  it('interpolates fitPoints accurately even when a manually built SplineCadEntity has stale controlPoints', () => {
    const manualFit: SplineCadEntity = {
      id: 'manual-fit',
      type: 'SPLINE',
      degree: 3,
      fitPoints: [
        { x: 0, y: 0 },
        { x: 20, y: 25 },
        { x: 50, y: 10 },
      ],
      controlPoints: [],
      closed: false,
      layer: '0',
      color: '#ffffff',
      visible: true,
      locked: false,
    };
    const pts = sampleSplinePoints(manualFit, 10);
    expect(dist(pts[0], { x: 0, y: 0 })).toBeLessThan(1e-9);
    expect(dist(pts[10], { x: 20, y: 25 })).toBeLessThan(1e-9);
    expect(dist(pts[20], { x: 50, y: 10 })).toBeLessThan(1e-9);
  });

  it('validates minimum point count, coincident consecutive points, closed seam coincidence, and coordinate bounds', () => {
    expect(() =>
      createCubicSpline({
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 10 },
        ],
        method: 'fit',
        closed: false,
        ...style,
      })
    ).toThrow();

    expect(() =>
      createCubicSpline({
        points: [
          { x: 0, y: 0 },
          { x: 1e-8, y: 0 },
          { x: 10, y: 10 },
        ],
        method: 'fit',
        closed: false,
        ...style,
      })
    ).toThrow();

    expect(() =>
      createCubicSpline({
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 10 },
          { x: 20, y: 0 },
          { x: 0, y: 0 }, // coincides with first point when closed
        ],
        method: 'fit',
        closed: true,
        ...style,
      })
    ).toThrow();

    expect(() =>
      createCubicSpline({
        points: [
          { x: 0, y: 0 },
          { x: 1e6 + 5, y: 10 },
          { x: 20, y: 0 },
        ],
        method: 'cv',
        closed: false,
        ...style,
      })
    ).toThrow();
  });

  it('computes spline bounding box, pointToSplineDistance, and line-spline intersections accurately', () => {
    const spline = createCubicSpline({
      points: [
        { x: 0, y: 0 },
        { x: 20, y: 20 },
        { x: 40, y: 0 },
      ],
      method: 'fit',
      closed: false,
      ...style,
    });

    const bbox = splineBoundingBox(spline);
    expect(bbox.minX).toBeCloseTo(0, 6);
    expect(bbox.maxX).toBeCloseTo(40, 6);
    expect(bbox.minY).toBeCloseTo(0, 6);
    expect(bbox.maxY).toBeCloseTo(20, 4);

    // Closest point from (20, 30) should be right at apex (20, 20), distance 10.
    const proj = pointToSplineDistance({ x: 20, y: 30 }, spline);
    expect(proj.point.x).toBeCloseTo(20, 6);
    expect(proj.point.y).toBeCloseTo(20, 6);
    expect(proj.distance).toBeCloseTo(10, 6);

    // Horizontal line y = 10 should intersect the arch symmetrically twice.
    const hits = intersectLineWithSpline({ x: -10, y: 10 }, { x: 1, y: 0 }, spline);
    expect(hits).toHaveLength(2);
    expect(hits[0].point.y).toBeCloseTo(10, 8);
    expect(hits[1].point.y).toBeCloseTo(10, 8);
    expect(hits[0].point.x + hits[1].point.x).toBeCloseTo(40, 6);
  });
});
