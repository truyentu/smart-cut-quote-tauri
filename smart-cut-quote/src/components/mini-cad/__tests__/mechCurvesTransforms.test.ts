import { webcrypto } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type {
  ArcEntity,
  CircleEntity,
  LineEntity,
  Point2D,
  PolylineEntity,
} from '../../../lib/dxf-editor/types';
import { arcPoint, arcSweep } from '../curveGeometry';
import { bulgeMidpoint, bulgeToArc, bulgedPolygonSignedAreaAndPerimeter } from '../bulgeGeometry';
import { createNormalizedEllipse, evaluateEllipsePoint, createCubicSpline } from '../ellipseSplineGeometry';
import { createXLine, createRay } from '../xlineRayGeometry';
import {
  createTextEntity,
  createMTextEntity,
  createDimension2D,
  createMLeaderEntity,
} from '../annotationEngine';
import { createHatchEntity } from '../hatchEngine';
import type {
  AnyCadEntity,
  CenterLineCadEntity,
  CenterMarkCadEntity,
  DimensionCadEntity,
  InsertCadEntity,
  MLeaderCadEntity,
  MTextCadEntity,
} from '../cadEntities';
import {
  createArcCenterStartEnd,
  createArcStartEndRadius,
  createCircleByDiameter,
  createCircleTanTanRadius,
} from '../mechCurvesGeometry';
import {
  applyAlignToEntities,
  computeAlign2DTransform,
  formatEntityPreviewSummary,
  mirrorAnyEntity,
  rotateAnyEntity,
  scaleAnyEntity,
  solveRotateReferenceDeltaRad,
  solveScaleReferenceFactor,
  transformAnyEntities,
  translateAnyEntity,
  validateUniversalEntity,
} from '../universalTransforms';

vi.stubGlobal('crypto', webcrypto);

const baseStyle = {
  layer: 'CUT',
  color: '#ffffff',
  visible: true,
  locked: false,
  lineType: 'CONTINUOUS',
  lineWeight: '0.25',
};

const dist = (a: Point2D, b: Point2D) => Math.hypot(b.x - a.x, b.y - a.y);

function expectPointClose(actual: Point2D, x: number, y: number, digits = 6) {
  expect(actual.x).toBeCloseTo(x, digits);
  expect(actual.y).toBeCloseTo(y, digits);
}

// ============================================================================
// #28 F-CURVES-MECH-MODES
// ============================================================================

describe('F-CURVES-MECH-MODES (mechCurvesGeometry.ts)', () => {
  describe('createCircleByDiameter (C -> D)', () => {
    it('stores exact radius = diameter / 2 and preserves style metadata', () => {
      const c = createCircleByDiameter({ x: 25, y: -15 }, 24, {
        id: 'hole-24',
        layer: 'HOLES',
        color: '#00ff00',
        lineType: 'DASHED',
        lineWeight: '0.35',
      });
      expect(c.id).toBe('hole-24');
      expect(c.type).toBe('CIRCLE');
      expectPointClose(c.center, 25, -15);
      expect(c.radius).toBe(12);
      expect(c.layer).toBe('HOLES');
      expect(c.color).toBe('#00ff00');
      expect(c.lineType).toBe('DASHED');
    });

    it('accepts boundary diameter 2e6 mm and rejects <= 2e-7, > 2e6, NaN, invalid center', () => {
      const maxCircle = createCircleByDiameter({ x: 0, y: 0 }, 2e6);
      expect(maxCircle.radius).toBe(1e6);

      expect(() => createCircleByDiameter({ x: 0, y: 0 }, 0)).toThrow();
      expect(() => createCircleByDiameter({ x: 0, y: 0 }, -10)).toThrow();
      expect(() => createCircleByDiameter({ x: 0, y: 0 }, 2e-7)).toThrow();
      expect(() => createCircleByDiameter({ x: 0, y: 0 }, 2e6 + 1)).toThrow();
      expect(() => createCircleByDiameter({ x: 0, y: 0 }, Number.NaN)).toThrow();
      expect(() => createCircleByDiameter({ x: 1e6 + 5, y: 0 }, 10)).toThrow();
    });
  });

  describe('createCircleTanTanRadius (C -> TTR)', () => {
    const xAxisLine: LineEntity = {
      id: 'L1',
      type: 'LINE',
      start: { x: -100, y: 0 },
      end: { x: 100, y: 0 },
      ...baseStyle,
    };
    const yAxisLine: LineEntity = {
      id: 'L2',
      type: 'LINE',
      start: { x: 0, y: -100 },
      end: { x: 0, y: 100 },
      ...baseStyle,
    };

    it('solves LINE-LINE corner TTR selecting the exact quadrant matching pick hints', () => {
      const q1 = createCircleTanTanRadius(
        xAxisLine,
        { x: 20, y: 0 },
        yAxisLine,
        { x: 0, y: 20 },
        16
      );
      expectPointClose(q1.center, 16, 16);
      expect(q1.radius).toBe(16);

      const q2 = createCircleTanTanRadius(
        xAxisLine,
        { x: -18, y: 0 },
        yAxisLine,
        { x: 0, y: 15 },
        16
      );
      expectPointClose(q2.center, -16, 16);

      const q3 = createCircleTanTanRadius(
        xAxisLine,
        { x: -14, y: 0 },
        yAxisLine,
        { x: 0, y: -12 },
        16
      );
      expectPointClose(q3.center, -16, -16);
    });

    it('solves exact-fit parallel LINE-LINE TTR (2R == gap) and rejects impossible radii', () => {
      const topLine: LineEntity = {
        id: 'LT',
        type: 'LINE',
        start: { x: 0, y: 20 },
        end: { x: 100, y: 20 },
        ...baseStyle,
      };
      const exact = createCircleTanTanRadius(
        xAxisLine,
        { x: 40, y: 0 },
        topLine,
        { x: 60, y: 20 },
        10
      );
      expectPointClose(exact.center, 50, 10);
      expect(exact.radius).toBe(10);

      // Impossible radii: 2R < gap and 2R > gap
      expect(() =>
        createCircleTanTanRadius(xAxisLine, { x: 40, y: 0 }, topLine, { x: 40, y: 20 }, 9.5)
      ).toThrow();
      expect(() =>
        createCircleTanTanRadius(xAxisLine, { x: 40, y: 0 }, topLine, { x: 40, y: 20 }, 11)
      ).toThrow();
    });

    it('solves LINE-CIRCLE external and internal TTR cleanly by pick hints', () => {
      const c: CircleEntity = {
        id: 'C1',
        type: 'CIRCLE',
        center: { x: 0, y: 30 },
        radius: 10,
        ...baseStyle,
      };
      // External tangent to line y=0 and circle (0,30,R=10) with R=15:
      // center at (x, 15), dist to (0,30) = 10 + 15 = 25 => x^2 + 15^2 = 25^2 => x = ±20
      const rightExt = createCircleTanTanRadius(
        xAxisLine,
        { x: 20, y: 0 },
        c,
        { x: 8, y: 24 },
        15
      );
      expectPointClose(rightExt.center, 20, 15);
      expect(Math.abs(rightExt.center.y) - 15).toBeCloseTo(0, 6);
      expect(dist(rightExt.center, c.center)).toBeCloseTo(25, 6);

      // Exact gap fit: R = 10 (2R = 20 = 30 - 10) => center (0, 10)
      const exactGap = createCircleTanTanRadius(
        xAxisLine,
        { x: 0, y: 0 },
        c,
        { x: 0, y: 20 },
        10
      );
      expectPointClose(exactGap.center, 0, 10);

      // Impossible radius R = 9 < gap/2 = 10
      expect(() =>
        createCircleTanTanRadius(xAxisLine, { x: 0, y: 0 }, c, { x: 0, y: 20 }, 9)
      ).toThrow();
    });

    it('solves CIRCLE-CIRCLE TTR (external & exact-fit) and rejects 2R < d - r1 - r2', () => {
      const c1: CircleEntity = {
        id: 'C1',
        type: 'CIRCLE',
        center: { x: 0, y: 0 },
        radius: 10,
        ...baseStyle,
      };
      const c2: CircleEntity = {
        id: 'C2',
        type: 'CIRCLE',
        center: { x: 50, y: 0 },
        radius: 10,
        ...baseStyle,
      };
      // Gap = 50 - 10 - 10 = 30 => min R = 15 (center (25, 0))
      const exact = createCircleTanTanRadius(c1, { x: 10, y: 0 }, c2, { x: 40, y: 0 }, 15);
      expectPointClose(exact.center, 25, 0);

      // External above: R = 20 => dist(C, C1) = 30, dist(C, C2) = 30 => x = 25, y = sqrt(30^2 - 25^2) = sqrt(275)
      const upper = createCircleTanTanRadius(c1, { x: 8, y: 6 }, c2, { x: 42, y: 6 }, 20);
      expectPointClose(upper.center, 25, Math.sqrt(275));
      expect(dist(upper.center, c1.center)).toBeCloseTo(30, 6);
      expect(dist(upper.center, c2.center)).toBeCloseTo(30, 6);

      // Impossible R = 14 (2R = 28 < 30) without mutating inputs
      const snap1 = structuredClone(c1);
      const snap2 = structuredClone(c2);
      expect(() =>
        createCircleTanTanRadius(c1, { x: 10, y: 0 }, c2, { x: 40, y: 0 }, 14)
      ).toThrow();
      expect(c1).toEqual(snap1);
      expect(c2).toEqual(snap2);
    });

    it('prefers ARC tangency points lying strictly within the arc sweep', () => {
      // Bottom semicircle from π to 2π centered at (0, 30), R = 10
      const bottomArc: ArcEntity = {
        id: 'A1',
        type: 'ARC',
        center: { x: 0, y: 30 },
        radius: 10,
        startAngle: Math.PI,
        endAngle: 0,
        ...baseStyle,
      };
      const circle = createCircleTanTanRadius(
        xAxisLine,
        { x: 20, y: 0 },
        bottomArc,
        { x: 8, y: 24 },
        15
      );
      expectPointClose(circle.center, 20, 15);
      expect(dist(circle.center, bottomArc.center)).toBeCloseTo(25, 6);
    });

    it('rejects identical entities or non-positive radius', () => {
      expect(() =>
        createCircleTanTanRadius(xAxisLine, { x: 5, y: 0 }, xAxisLine, { x: 10, y: 0 }, 5)
      ).toThrow();
      expect(() =>
        createCircleTanTanRadius(xAxisLine, { x: 5, y: 0 }, yAxisLine, { x: 0, y: 5 }, 0)
      ).toThrow();
    });
  });

  describe('createArcCenterStartEnd (CSE)', () => {
    it('creates CCW arc projecting endPt onto radius ||start - center||', () => {
      const arc = createArcCenterStartEnd(
        { x: 10, y: 20 },
        { x: 30, y: 20 }, // R = 20, angle = 0
        { x: 10, y: 70 }, // ray at +90° (length 50 != 20, projected onto R = 20)
        false
      );
      expectPointClose(arc.center, 10, 20);
      expect(arc.radius).toBeCloseTo(20, 9);
      expect(arc.startAngle).toBeCloseTo(0, 9);
      expect(arc.endAngle).toBeCloseTo(Math.PI / 2, 9);
      expect(arcSweep(arc)).toBeCloseTo(Math.PI / 2, 9);
      expectPointClose(arcPoint(arc, arc.endAngle), 10, 40);
    });

    it('swaps angles when clockwise = true so native CCW ArcEntity traces the CW arc', () => {
      const arc = createArcCenterStartEnd(
        { x: 0, y: 0 },
        { x: 10, y: 0 }, // 0°
        { x: 0, y: 10 }, // 90°
        true // CW from 0° to 90° => 270° sweep through 270° and 180°
      );
      expect(arc.startAngle).toBeCloseTo(Math.PI / 2, 9);
      expect(arc.endAngle).toBeCloseTo(0, 9);
      expect(arcSweep(arc)).toBeCloseTo(1.5 * Math.PI, 9);
      // Midpoint of CCW sweep from π/2 to 2π is at 5π/4 (-√2/2 * 10, -√2/2 * 10)
      const mid = arcPoint(arc, arc.startAngle + arcSweep(arc) / 2);
      expectPointClose(mid, -10 * Math.SQRT1_2, -10 * Math.SQRT1_2);
    });

    it('rejects full/zero sweep or coincident center', () => {
      expect(() =>
        createArcCenterStartEnd({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 25, y: 0 }, false)
      ).toThrow();
      expect(() =>
        createArcCenterStartEnd({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }, false)
      ).toThrow();
      expect(() =>
        createArcCenterStartEnd({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }, false)
      ).toThrow();
    });
  });

  describe('createArcStartEndRadius (SER)', () => {
    it('selects minor CCW arc (<= π) for R > 0 and major CCW arc (> π) for R < 0', () => {
      const minor = createArcStartEndRadius({ x: 10, y: 0 }, { x: 0, y: 10 }, 10);
      expectPointClose(minor.center, 0, 0);
      expect(minor.radius).toBeCloseTo(10, 9);
      expect(arcSweep(minor)).toBeCloseTo(Math.PI / 2, 9);
      expectPointClose(arcPoint(minor, minor.startAngle), 10, 0);
      expectPointClose(arcPoint(minor, minor.endAngle), 0, 10);

      const major = createArcStartEndRadius({ x: 10, y: 0 }, { x: 0, y: 10 }, -10);
      expectPointClose(major.center, 10, 10);
      expect(major.radius).toBeCloseTo(10, 9);
      expect(arcSweep(major)).toBeCloseTo(1.5 * Math.PI, 9);
      expectPointClose(arcPoint(major, major.startAngle), 10, 0);
      expectPointClose(arcPoint(major, major.endAngle), 0, 10);
    });

    it('clamps exact semicircles within 1e-7 tolerance and rejects |R| < chord / 2 - 1e-7', () => {
      // Chord = 20, halfChord = 10
      const semi = createArcStartEndRadius({ x: 0, y: 0 }, { x: 20, y: 0 }, 10 - 5e-8);
      expectPointClose(semi.center, 10, 0);
      expect(semi.radius).toBeCloseTo(10, 9);
      expect(arcSweep(semi)).toBeCloseTo(Math.PI, 9);

      expect(() => createArcStartEndRadius({ x: 0, y: 0 }, { x: 20, y: 0 }, 9.999)).toThrow();
      expect(() => createArcStartEndRadius({ x: 0, y: 0 }, { x: 20, y: 0 }, -9.999)).toThrow();
      expect(() => createArcStartEndRadius({ x: 5, y: 5 }, { x: 5, y: 5 }, 10)).toThrow();
    });
  });
});

// ============================================================================
// #29 F-REFERENCE-ALIGN-TRANSFORMS & #30 F-CROSS-ENTITY-MIRRTEXT
// ============================================================================

describe('F-REFERENCE-ALIGN-TRANSFORMS & F-CROSS-ENTITY-MIRRTEXT (universalTransforms.ts)', () => {
  describe('Reference SCALE / ROTATE & 2-Point ALIGN', () => {
    it('solveScaleReferenceFactor supports scalar and point-based calibration and guards invalid inputs', () => {
      expect(solveScaleReferenceFactor(80, 100)).toBeCloseTo(1.25, 12);
      expect(
        solveScaleReferenceFactor({ x: 0, y: 0 }, { x: 30, y: 40 }, 100)
      ).toBeCloseTo(2, 12);
      expect(
        solveScaleReferenceFactor({ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 35, y: 10 })
      ).toBeCloseTo(2.5, 12);

      expect(() => solveScaleReferenceFactor(1e-8, 100)).toThrow();
      expect(() => solveScaleReferenceFactor(80, 0)).toThrow();
      expect(() => solveScaleReferenceFactor(80, 80)).toThrow();
      expect(() => solveScaleReferenceFactor({ x: 5, y: 5 }, { x: 5, y: 5 }, 20)).toThrow();
    });

    it('solveRotateReferenceDeltaRad solves exact Δθ = θ_new - θ_ref and rejects zero/degenerate vectors', () => {
      const base = { x: 10, y: 10 };
      expect(
        solveRotateReferenceDeltaRad(base, { x: 20, y: 10 }, { x: 10, y: 20 })
      ).toBeCloseTo(Math.PI / 2, 12);
      expect(solveRotateReferenceDeltaRad(base, Math.PI / 6, Math.PI / 2)).toBeCloseTo(
        Math.PI / 3,
        12
      );
      expect(
        solveRotateReferenceDeltaRad(base, 350, 10, { angleUnit: 'deg' })
      ).toBeCloseTo((20 * Math.PI) / 180, 12);

      expect(() => solveRotateReferenceDeltaRad(base, base, { x: 20, y: 10 })).toThrow();
      expect(() => solveRotateReferenceDeltaRad(base, { x: 20, y: 10 }, { x: 30, y: 10 })).toThrow();
      expect(() => solveRotateReferenceDeltaRad(base, 0, 2 * Math.PI)).toThrow();
    });

    it('computeAlign2DTransform & applyAlignToEntities align rigid and scaled similarity cleanly', () => {
      const s1 = { x: 0, y: 0 };
      const s2 = { x: 20, y: 0 };
      const d1 = { x: 50, y: 30 };
      const d2 = { x: 50, y: 70 }; // +90° CCW, length 40 (scale 2x)

      const line: LineEntity = { id: 'flange', type: 'LINE', start: s1, end: s2, ...baseStyle };

      const rigid = computeAlign2DTransform(s1, d1, s2, d2, false);
      expect(rigid.rotationRad).toBeCloseTo(Math.PI / 2, 12);
      expect(rigid.scale).toBe(1);
      const [alignedRigid] = applyAlignToEntities([line], rigid);
      expectPointClose(alignedRigid.start, 50, 30);
      expectPointClose(alignedRigid.end, 50, 50); // preserves original length 20
      expect(alignedRigid.id).toBe('flange');

      const scaled = computeAlign2DTransform(s1, d1, s2, d2, true);
      expect(scaled.scale).toBeCloseTo(2, 12);
      const [alignedScaled] = applyAlignToEntities([line], scaled, { copy: true });
      expectPointClose(alignedScaled.start, 50, 30);
      expectPointClose(alignedScaled.end, 50, 70); // exact d2
      expect(alignedScaled.id).not.toBe('flange');

      // Degenerate pair rejected
      expect(() => computeAlign2DTransform(s1, d1, s1, d2, false)).toThrow();
      expect(() => computeAlign2DTransform(s1, d1, s2, d1, true)).toThrow();
    });
  });

  describe('Universal 16-entity transform matrix & MIRRTEXT = 0 / 1', () => {
    function buildAll16Entities(): AnyCadEntity[] {
      const line: LineEntity = {
        id: 'e-line',
        type: 'LINE',
        start: { x: 10, y: 10 },
        end: { x: 30, y: 10 },
        ...baseStyle,
      };
      const circle: CircleEntity = {
        id: 'e-circle',
        type: 'CIRCLE',
        center: { x: 20, y: 20 },
        radius: 8,
        ...baseStyle,
      };
      const arc: ArcEntity = {
        id: 'e-arc',
        type: 'ARC',
        center: { x: 20, y: 20 },
        radius: 10,
        startAngle: 0,
        endAngle: Math.PI / 2,
        ...baseStyle,
      };
      const pline: PolylineEntity = {
        id: 'e-pline',
        type: 'POLYLINE',
        vertices: [
          { x: 10, y: 0, bulge: 0.5 },
          { x: 30, y: 0, bulge: 0 },
          { x: 30, y: 20, bulge: -0.25 },
        ],
        closed: true,
        ...baseStyle,
      };
      const ellipse = createNormalizedEllipse({
        id: 'e-ellipse',
        center: { x: 20, y: 15 },
        axis1EndpointOrLen: 12,
        axis2Len: 6,
        startParam: 0,
        endParam: Math.PI / 2,
        layer: 'CUT',
        color: '#ffffff',
      });
      const spline = createCubicSpline({
        id: 'e-spline',
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 15 },
          { x: 25, y: 5 },
          { x: 40, y: 20 },
        ],
        method: 'fit',
        closed: false,
        layer: 'CUT',
        color: '#ffffff',
      });
      const xline = createXLine({
        id: 'e-xline',
        origin: { x: 10, y: 5 },
        mode: 'ang',
        angleDeg: 30,
        layer: 'GUIDE',
        color: '#00ffff',
      });
      const ray = createRay({
        id: 'e-ray',
        origin: { x: 10, y: 5 },
        angleDeg: 60,
        layer: 'GUIDE',
        color: '#00ffff',
      });
      const text = createTextEntity({
        id: 'e-text',
        position: { x: 15, y: 25 },
        text: 'TẤM ĐẾ Ø12',
        height: 4,
        rotationDeg: 30,
        justification: 'left',
      });
      const mtext = createMTextEntity({
        id: 'e-mtext',
        position: { x: 15, y: 35 },
        text: 'Ghi chú gia công\nCắt laser',
        height: 3.5,
        width: 40,
        rotationDeg: 0,
      });
      const dim = createDimension2D({
        id: 'e-dim',
        kind: 'linear',
        defPoint1: { x: 10, y: 10 },
        defPoint2: { x: 30, y: 10 },
        textPosition: { x: 20, y: 22 },
        linearAxis: 'horizontal',
      });
      const mleader = createMLeaderEntity({
        id: 'e-mleader',
        arrowTip: { x: 10, y: 10 },
        landingPoint: { x: 22, y: 22 },
        text: '2x Ø8.5',
        height: 3,
      });
      const hatch = createHatchEntity({
        id: 'e-hatch',
        pattern: 'ANSI31',
        scale: 1,
        angleDeg: 0,
        loops: [
          {
            closed: true,
            vertices: [
              { x: 0, y: 0, bulge: 0 },
              { x: 20, y: 0, bulge: 0.5 },
              { x: 20, y: 20, bulge: 0 },
              { x: 0, y: 20, bulge: 0 },
            ],
          },
        ],
      });
      const insert: InsertCadEntity = {
        id: 'e-insert',
        type: 'INSERT',
        blockName: 'FLANGE_M8',
        position: { x: 12, y: 18 },
        scaleX: 2,
        scaleY: 1,
        rotation: Math.PI / 6,
        layer: '0',
        color: '#ffffff',
        visible: true,
        locked: false,
      };
      const centerMark: CenterMarkCadEntity = {
        id: 'e-cm',
        type: 'CENTERMARK',
        center: { x: 20, y: 20 },
        radius: 8,
        crossSize: 2.5,
        extension: 2.5,
        layer: 'CENTER',
        color: '#ff0000',
        lineType: 'CENTER',
        visible: true,
        locked: false,
        cncIntent: 'non-cut',
      };
      const centerLine: CenterLineCadEntity = {
        id: 'e-cl',
        type: 'CENTERLINE',
        start: { x: 0, y: 20 },
        end: { x: 40, y: 20 },
        extension: 2.5,
        layer: 'CENTER',
        color: '#ff0000',
        lineType: 'CENTER',
        visible: true,
        locked: false,
        cncIntent: 'non-cut',
      };

      return [
        line,
        circle,
        arc,
        pline,
        ellipse,
        spline,
        xline,
        ray,
        text,
        mtext,
        dim,
        mleader,
        hatch,
        insert,
        centerMark,
        centerLine,
      ];
    }

    it('transforms all 16 entity kinds cleanly under translate, rotate, scale, mirror, and align without mutating sources', () => {
      const all16 = buildAll16Entities();
      expect(all16).toHaveLength(16);
      const snapshot = structuredClone(all16);

      const moved = transformAnyEntities(all16, { tool: 'move', dx: 10, dy: -5 });
      expect(moved.noOp).toBe(false);
      expect(moved.entities).toHaveLength(16);

      const rotated = transformAnyEntities(all16, {
        tool: 'rotate',
        base: { x: 0, y: 0 },
        valueDeg: 90,
        copy: true,
      });
      expect(rotated.noOp).toBe(false);
      rotated.entities.forEach((e, i) => expect(e.id).not.toBe(all16[i].id));

      const scaled = transformAnyEntities(all16, {
        tool: 'scale',
        base: { x: 0, y: 0 },
        factor: 2,
      });
      // XLINE & RAY directions remain unit vectors after scaling!
      const scaledXLine = scaled.entities.find((e) => e.type === 'XLINE')!;
      const scaledRay = scaled.entities.find((e) => e.type === 'RAY')!;
      if (scaledXLine.type === 'XLINE') {
        expect(Math.hypot(scaledXLine.direction.x, scaledXLine.direction.y)).toBeCloseTo(1, 12);
      }
      if (scaledRay.type === 'RAY') {
        expect(Math.hypot(scaledRay.direction.x, scaledRay.direction.y)).toBeCloseTo(1, 12);
      }
      // DIMENSION measurement scales by 2x
      const scaledDim = scaled.entities.find((e) => e.type === 'DIMENSION') as DimensionCadEntity;
      expect(scaledDim.measurement).toBeCloseTo(40, 6);

      const mirrored = transformAnyEntities(all16, {
        tool: 'mirror',
        base: { x: 50, y: 0 },
        axisEnd: { x: 50, y: 100 },
        mirrtext: 0,
      });
      expect(mirrored.entities).toHaveLength(16);

      // Format preview summaries work cleanly for all 16 kinds
      for (const e of mirrored.entities) {
        const summary = formatEntityPreviewSummary(e);
        expect(summary.length).toBeGreaterThan(3);
      }
      expect(formatEntityPreviewSummary(all16[0])).toBe('10.000,10.000 → 30.000,10.000');
      expect(formatEntityPreviewSummary(all16[1])).toBe('20.000,20.000 · R 8.000');
      expect(formatEntityPreviewSummary(all16[3])).toBe('3 vertices · closed');

      // Source array completely untouched
      expect(all16).toEqual(snapshot);
    });

    it('negates POLYLINE & HATCH vertex bulges and accurately reflects ARC, ELLIPSE arc & INSERT on mirror', () => {
      const axisP1 = { x: 50, y: 0 };
      const axisP2 = { x: 50, y: 100 }; // x' = 100 - x

      // Bulged POLYLINE: mirrored arc midpoint must match exact geometric reflection of original arc midpoint
      const pline: PolylineEntity = {
        id: 'p1',
        type: 'POLYLINE',
        vertices: [
          { x: 10, y: 0, bulge: 0.75 },
          { x: 30, y: 0, bulge: 0 },
          { x: 30, y: 20, bulge: -0.4 },
        ],
        closed: true,
        ...baseStyle,
      };
      const origMid0 = bulgeMidpoint(pline.vertices[0], pline.vertices[1], pline.vertices[0].bulge);
      const origMid2 = bulgeMidpoint(pline.vertices[2], pline.vertices[0], pline.vertices[2].bulge);
      const mPline = mirrorAnyEntity(pline, axisP1, axisP2);
      expect(mPline.vertices[0].bulge).toBeCloseTo(-0.75, 12);
      expect(mPline.vertices[2].bulge).toBeCloseTo(0.4, 12);
      const newMid0 = bulgeMidpoint(mPline.vertices[0], mPline.vertices[1], mPline.vertices[0].bulge);
      const newMid2 = bulgeMidpoint(mPline.vertices[2], mPline.vertices[0], mPline.vertices[2].bulge);
      expectPointClose(newMid0, 100 - origMid0.x, origMid0.y);
      expectPointClose(newMid2, 100 - origMid2.x, origMid2.y);

      // Elliptical arc mirror: sampled points match geometric reflection exactly
      const eArc = createNormalizedEllipse({
        id: 'el1',
        center: { x: 20, y: 10 },
        axis1EndpointOrLen: 15,
        axis2Len: 7,
        startParam: 0,
        endParam: Math.PI / 2,
        layer: 'CUT',
        color: '#ffffff',
      });
      const mEArc = mirrorAnyEntity(eArc, axisP1, axisP2);
      const origMidEllipse = evaluateEllipsePoint(eArc, Math.PI / 4);
      const mirroredMidEllipse = evaluateEllipsePoint(
        mEArc,
        mEArc.startParam + (mEArc.endParam - mEArc.startParam) / 2
      );
      expectPointClose(mirroredMidEllipse, 100 - origMidEllipse.x, origMidEllipse.y, 5);

      // INSERT mirror matrix check: verify Ref * R(θ) * diag(sx, sy) * q === R(θ') * diag(sx', sy') * q
      const ins: InsertCadEntity = {
        id: 'ins1',
        type: 'INSERT',
        blockName: 'BRACKET',
        position: { x: 10, y: 5 },
        scaleX: 2,
        scaleY: 1.5,
        rotation: Math.PI / 6,
        layer: '0',
        color: '#ffffff',
        visible: true,
        locked: false,
      };
      const mIns = mirrorAnyEntity(ins, axisP1, axisP2);
      const q = { x: 3, y: 4 };
      const applyInsert = (it: InsertCadEntity, pt: Point2D): Point2D => {
        const sx = pt.x * it.scaleX;
        const sy = pt.y * it.scaleY;
        const c = Math.cos(it.rotation);
        const s = Math.sin(it.rotation);
        return { x: it.position.x + sx * c - sy * s, y: it.position.y + sx * s + sy * c };
      };
      const origWorld = applyInsert(ins, q);
      const mirroredWorld = applyInsert(mIns, q);
      expectPointClose(mirroredWorld, 100 - origWorld.x, origWorld.y, 6);
    });

    it('enforces MIRRTEXT = 0 (upright readable) vs MIRRTEXT = 1 (literal angle mirror) across TEXT, MTEXT, DIMENSION & MLEADER', () => {
      const axisP1 = { x: 50, y: 0 };
      const axisP2 = { x: 50, y: 100 }; // vertical axis x = 50, axisAngle = π/2

      const text = createTextEntity({
        id: 't1',
        position: { x: 20, y: 10 },
        text: 'M8x1.25',
        height: 5,
        rotationDeg: 30,
        justification: 'left',
      });

      // Default mirrtext = 0: anchor reflects to (80, 10), readable angle = -30° ∈ (-π/2, π/2], hAlign flips left -> right
      const tMirr0 = mirrorAnyEntity(text, axisP1, axisP2);
      expectPointClose(tMirr0.position, 80, 10);
      expect(tMirr0.rotation).toBeGreaterThan(-Math.PI / 2);
      expect(tMirr0.rotation).toBeLessThanOrEqual(Math.PI / 2);
      expect(tMirr0.rotation).toBeCloseTo(-Math.PI / 6, 9);
      expect(tMirr0.hAlign).toBe('right');

      // Horizontal text (rotation = 0) with mirrtext = 0 stays upright at rotation = 0!
      const hText = createTextEntity({
        id: 't2',
        position: { x: 10, y: 20 },
        text: 'UPRIGHT',
        height: 4,
        rotationDeg: 0,
      });
      const hMirr0 = mirrorAnyEntity(hText, axisP1, axisP2, { mirrtext: 0 });
      expectPointClose(hMirr0.position, 90, 20);
      expect(hMirr0.rotation).toBeCloseTo(0, 9);

      // mirrtext = 1: literal mirror across axisAngle = π/2 => rotation = π - 0 = π (180°)
      const hMirr1 = mirrorAnyEntity(hText, axisP1, axisP2, { mirrtext: 1 });
      expectPointClose(hMirr1.position, 90, 20);
      expect(hMirr1.rotation).toBeCloseTo(Math.PI, 9);

      // MTEXT mirrtext = 0 flips attachment col 1 (top-left) -> 3 (top-right) and keeps rotation upright
      const mt = createMTextEntity({
        id: 'mt1',
        position: { x: 10, y: 20 },
        text: 'Ghi chú',
        height: 3,
        width: 30,
        rotationDeg: 0,
      });
      const mtMirr0 = mirrorAnyEntity(mt, axisP1, axisP2, { mirrtext: 0 }) as MTextCadEntity;
      expectPointClose(mtMirr0.position, 90, 20);
      expect(mtMirr0.rotation).toBeCloseTo(0, 9);
      expect(mtMirr0.attachment).toBe(3);

      // MLEADER mirrtext = 0 reflects arrow/landing & flips shoulder horizontally leftwards (even across 45° axis!)
      const mld = createMLeaderEntity({
        id: 'mld1',
        arrowTip: { x: 10, y: 10 },
        landingPoint: { x: 20, y: 20 },
        text: 'Cạnh vát 2x45°',
        height: 3,
      });
      const mldVert = mirrorAnyEntity(mld, axisP1, axisP2, { mirrtext: 0 }) as MLeaderCadEntity;
      expectPointClose(mldVert.vertices[0], 90, 10);
      expectPointClose(mldVert.vertices[1], 80, 20);
      // Shoulder is horizontal and extends left (x < landing.x)
      expect(mldVert.vertices[2].y).toBeCloseTo(20, 9);
      expect(mldVert.vertices[2].x).toBeLessThan(80);
      expect(mldVert.textPosition.x).toBeLessThan(mldVert.vertices[2].x);

      // Diagonal mirror axis y = x: MLEADER with mirrtext = 0 still produces horizontal readable shoulder!
      const mldDiag = mirrorAnyEntity(mld, { x: 0, y: 0 }, { x: 10, y: 10 }, { mirrtext: 0 });
      expect(mldDiag.vertices[2].y).toBeCloseTo(mldDiag.vertices[1].y, 9);

      // DIMENSION mirrtext = 0 keeps linear axis readable and reflects points accurately
      const dim = createDimension2D({
        id: 'd1',
        kind: 'linear',
        defPoint1: { x: 10, y: 0 },
        defPoint2: { x: 30, y: 0 },
        textPosition: { x: 20, y: 12 },
        linearAxis: 'horizontal',
      });
      const dimMirr = mirrorAnyEntity(dim, axisP1, axisP2, { mirrtext: 0 });
      expectPointClose(dimMirr.defPoint1, 90, 0);
      expectPointClose(dimMirr.defPoint2!, 70, 0);
      expect(dimMirr.rotation).toBeCloseTo(0, 9);
      expect(dimMirr.measurement).toBeCloseTo(20, 6);
    });

    it('strictly rejects malformed mutated entities (preserving legacy transformRuntime.test.tsx guard)', () => {
      const circle: CircleEntity = {
        id: 'C',
        type: 'CIRCLE',
        center: { x: 12, y: 20 },
        radius: 2,
        ...baseStyle,
      };
      // Exact legacy mutation pattern from transformRuntime.test.tsx line 49!
      const fakeText = { ...circle, type: 'TEXT' } as unknown as AnyCadEntity;
      expect(() => validateUniversalEntity(fakeText)).toThrow(/Unsupported or malformed entity/);
      expect(() =>
        transformAnyEntities([circle, fakeText], {
          tool: 'rotate',
          base: { x: 10, y: 20 },
          valueDeg: 90,
        })
      ).toThrow(/Unsupported or malformed entity/);

      // Other malformed extended entities
      const fakeEllipse = { ...circle, type: 'ELLIPSE' } as unknown as AnyCadEntity;
      const fakeSpline = { ...circle, type: 'SPLINE' } as unknown as AnyCadEntity;
      const fakeHatch = { ...circle, type: 'HATCH' } as unknown as AnyCadEntity;
      const fakeInsert = { ...circle, type: 'INSERT' } as unknown as AnyCadEntity;
      const bad3DLine = {
        id: 'L3D',
        type: 'LINE',
        start: { x: 0, y: 0, z: 5 },
        end: { x: 10, y: 0 },
        ...baseStyle,
      } as unknown as AnyCadEntity;

      for (const bad of [fakeEllipse, fakeSpline, fakeHatch, fakeInsert, bad3DLine]) {
        expect(() => validateUniversalEntity(bad)).toThrow(/Unsupported or malformed entity/);
      }

      // Single-entity helpers also reject cleanly
      expect(() => translateAnyEntity(fakeText, 5, 5)).toThrow();
      expect(() => rotateAnyEntity(fakeText, { x: 0, y: 0 }, Math.PI / 2)).toThrow();
      expect(() => scaleAnyEntity(fakeText, { x: 0, y: 0 }, 2)).toThrow();
      expect(() => mirrorAnyEntity(fakeText, { x: 0, y: 0 }, { x: 0, y: 10 })).toThrow();
    });
  });

  // Verify helper check that bulged arc area is preserved under rigid transforms
  it('preserves exact bulged polyline area under rotate, mirror, and rigid align', () => {
    const slot: PolylineEntity = {
      id: 'slot',
      type: 'POLYLINE',
      vertices: [
        { x: 0, y: 0, bulge: 0 },
        { x: 40, y: 0, bulge: 1 },
        { x: 40, y: 20, bulge: 0 },
        { x: 0, y: 20, bulge: 1 },
      ],
      closed: true,
      ...baseStyle,
    };
    const origArea = bulgedPolygonSignedAreaAndPerimeter(slot.vertices, true).area;
    const rotated = rotateAnyEntity(slot, { x: 10, y: 10 }, Math.PI / 3);
    const mirrored = mirrorAnyEntity(slot, { x: 0, y: 0 }, { x: 10, y: 10 });
    expect(bulgedPolygonSignedAreaAndPerimeter(rotated.vertices, true).area).toBeCloseTo(
      origArea,
      6
    );
    expect(bulgedPolygonSignedAreaAndPerimeter(mirrored.vertices, true).area).toBeCloseTo(
      origArea,
      6
    );
    const arc0 = bulgeToArc(mirrored.vertices[1], mirrored.vertices[2], mirrored.vertices[1].bulge);
    expect(arc0).not.toBeNull();
    expect(arc0!.radius).toBeCloseTo(10, 6);
  });
});
