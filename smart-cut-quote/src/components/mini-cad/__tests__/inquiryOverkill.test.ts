import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ArcEntity,
  CADEntity,
  CircleEntity,
  LineEntity,
  PolylineEntity,
  PolylineVertex,
} from '../../../lib/dxf-editor/types';
import {
  formatEntityListReport,
  formatIdPoint,
  measureCurveRadius,
  measureDistance,
  measureNetArea,
  measureQuickAtCursor,
} from '../inquiryMeasure';
import { InquiryOverlayPanel, type InquiryMode } from '../InquiryOverlayPanel';
import { auditOverkill, type OverkillAuditResult, type OverkillOptions } from '../overkillCleanup';
import { OverkillDialog } from '../OverkillDialog';

afterEach(cleanup);

const base = {
  layer: 'CUT',
  color: '#a4e7c2',
  visible: true,
  locked: false,
};

const makeLine = (
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  extra: Partial<LineEntity> & { lineType?: string; lineWeight?: string } = {}
): LineEntity => ({
  id,
  type: 'LINE',
  start: { x: x1, y: y1 },
  end: { x: x2, y: y2 },
  ...base,
  ...extra,
});

const makeCircle = (
  id: string,
  cx: number,
  cy: number,
  radius: number,
  extra: Partial<CircleEntity> & { lineType?: string; lineWeight?: string } = {}
): CircleEntity => ({
  id,
  type: 'CIRCLE',
  center: { x: cx, y: cy },
  radius,
  ...base,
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
  ...base,
  ...extra,
});

const makePoly = (
  id: string,
  vertices: PolylineVertex[],
  closed = false,
  extra: Partial<PolylineEntity> = {}
): PolylineEntity => ({
  id,
  type: 'POLYLINE',
  vertices,
  closed,
  ...base,
  ...extra,
});

describe('inquiryMeasure (F-INQUIRY-MEASURE)', () => {
  it('computes exact 2-point distance, dx, dy, and WCS angle across all quadrants', () => {
    const q1 = measureDistance({ x: 10, y: 20 }, { x: 40, y: 60 });
    expect(q1.distance).toBeCloseTo(50, 8);
    expect(q1.dx).toBe(30);
    expect(q1.dy).toBe(40);
    expect(q1.angleDeg).toBeCloseTo((Math.atan2(40, 30) * 180) / Math.PI, 8);

    const q3 = measureDistance({ x: 10, y: 10 }, { x: 0, y: 0 });
    expect(q3.angleDeg).toBeCloseTo(225, 8);

    const zero = measureDistance({ x: 5, y: 5 }, { x: 5, y: 5 });
    expect(zero.distance).toBe(0);
    expect(zero.angleDeg).toBe(0);
  });

  it('measures Quick horizontal/vertical clearances and nearby right-angle corners around cursor', () => {
    const box = makePoly(
      'BOX',
      [
        { x: 0, y: 0 },
        { x: 120, y: 0 },
        { x: 120, y: 80 },
        { x: 0, y: 80 },
      ],
      true
    );
    const hole = makeCircle('HOLE', 60, 40, 10);
    const hiddenWall = makeLine('HID', 30, 0, 30, 80, { visible: false });

    // Cursor at (20, 40): left hits x=0, right hits hole rim at x=50 => H = 50; V hits y=0..80 => V = 80
    const quick = measureQuickAtCursor([box, hole, hiddenWall], { x: 20, y: 40 });
    expect(quick.horizontal?.distance).toBeCloseTo(50, 6);
    expect(quick.vertical?.distance).toBeCloseTo(80, 6);
    expect(quick.nearbyCorner?.angleDeg).toBeCloseTo(90, 4);
    expect(quick.nearbyCorner?.isRightAngle).toBe(true);
  });

  it('measures radius & diameter on CIRCLE, ARC, and nearest bulged POLYLINE segment', () => {
    const c = measureCurveRadius(makeCircle('C1', 5, 10, 12.5));
    expect(c.radius).toBe(12.5);
    expect(c.diameter).toBe(25);
    expect(c.center).toEqual({ x: 5, y: 10 });

    const a = measureCurveRadius(makeArc('A1', 0, 0, 15, 0, Math.PI / 2));
    expect(a.radius).toBe(15);
    expect(a.diameter).toBe(30);
    expect(a.arcLength).toBeCloseTo(7.5 * Math.PI, 6);

    // Polyline with two different bulged arcs (r=5 near left, r=10 near right)
    const poly = makePoly('BP', [
      { x: 0, y: 0, bulge: -1 }, // center (5, 0), r = 5, top at (5, 5)
      { x: 10, y: 0 },
      { x: 30, y: 0, bulge: -1 }, // center (40, 0), r = 10, top at (40, 10)
      { x: 50, y: 0 },
    ]);
    const nearLeft = measureCurveRadius(poly, { x: 5, y: 5.2 });
    expect(nearLeft.radius).toBeCloseTo(5, 6);
    const nearRight = measureCurveRadius(poly, { x: 40, y: 9.8 });
    expect(nearRight.radius).toBeCloseTo(10, 6);

    expect(() => measureCurveRadius(makeLine('L1', 0, 0, 10, 0))).toThrow(/CIRCLE, ARC/);
  });

  it('computes hole-aware Net Enclosed Area & Total Cut Perimeter (depth-1 holes only) without mutating inputs', () => {
    // Outer 100x60 bracket plate = 6000 mm², outer perimeter = 320 mm
    const plate = makePoly(
      'PLATE',
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 60 },
        { x: 0, y: 60 },
      ],
      true
    );
    // Depth-1 circular hole R=10 at (25, 30)
    const hole = makeCircle('HOLE1', 25, 30, 10);
    // Depth-2 island R=3 strictly inside HOLE1 (must NOT be subtracted from PLATE!)
    const island = makeCircle('ISLAND', 25, 30, 3);
    // Depth-1 bulged slot inside plate: straight length 20, height 10 (R=5 semicircles) at x=55..75, y=25..35
    const slot = makePoly(
      'SLOT1',
      [
        { x: 55, y: 25 },
        { x: 75, y: 25, bulge: 1 },
        { x: 75, y: 35 },
        { x: 55, y: 35, bulge: 1 },
      ],
      true
    );
    // Disjoint outside circle (must be ignored)
    const outside = makeCircle('OUTSIDE', 200, 30, 8);

    const entities: CADEntity[] = [plate, hole, island, slot, outside];
    const snapshot = structuredClone(entities);

    // Pick interior point in plate material (10, 10)
    const byPoint = measureNetArea(entities, { x: 10, y: 10 });
    const holeArea = Math.PI * 100;
    const slotArea = 20 * 10 + Math.PI * 25;
    const expectedNet = 6000 - holeArea - slotArea;
    const expectedPerimeter = 320 + 2 * Math.PI * 10 + (40 + 2 * Math.PI * 5);

    expect(byPoint.outerId).toBe('PLATE');
    expect(byPoint.grossArea).toBeCloseTo(6000, 6);
    expect(byPoint.holesCount).toBe(2);
    expect(byPoint.holeIds).toEqual(['HOLE1', 'SLOT1']);
    expect(byPoint.netArea).toBeCloseTo(expectedNet, 5);
    expect(byPoint.totalCutPerimeter).toBeCloseTo(expectedPerimeter, 5);

    // Resolve by explicit ID matches identical metrics
    const byId = measureNetArea(entities, 'PLATE');
    expect(byId).toEqual(byPoint);

    // Picking inside HOLE1 (outside ISLAND) resolves HOLE1 as smallest enclosing contour with ISLAND as depth-1 hole!
    const insideHole = measureNetArea(entities, { x: 20, y: 30 });
    expect(insideHole.outerId).toBe('HOLE1');
    expect(insideHole.holeIds).toEqual(['ISLAND']);
    expect(insideHole.netArea).toBeCloseTo(Math.PI * (100 - 9), 5);

    // Strictly read-only guarantee
    expect(entities).toEqual(snapshot);
  });

  it('formats structured LIST reports and WCS ID coordinates', () => {
    const poly = makePoly(
      'P_BULGE',
      [
        { x: 0, y: 0, bulge: 1 },
        { x: 10, y: 0 },
      ],
      false
    );
    const report = formatEntityListReport(poly);
    expect(report.id).toBe('P_BULGE');
    expect(report.type).toBe('POLYLINE');
    expect(report.lineType).toBe('ByLayer');
    expect(report.lineWeight).toBe('ByLayer');
    expect(report.length).toBeCloseTo(Math.PI * 5, 6);
    expect(report.area).toBe(0);
    expect(report.lines.some(l => l.includes('bulge = 1.000000'))).toBe(true);

    const idRes = formatIdPoint({ x: 12.5, y: -3.25 });
    expect(idRes).toEqual({
      x: 12.5,
      y: -3.25,
      z: 0,
      text: 'X = 12.500 mm, Y = -3.250 mm, Z = 0.000 mm',
    });
  });
});

describe('InquiryOverlayPanel UI', () => {
  it('renders mode pills, formatted area/distance metrics, switches modes, and closes via button/Esc', () => {
    const onModeChange = vi.fn<(m: InquiryMode) => void>();
    const onClose = vi.fn();

    render(
      createElement(InquiryOverlayPanel, {
        mode: 'area',
        onModeChange,
        onClose,
        areaResult: {
          outerId: 'PLATE',
          grossArea: 6000,
          netArea: 5250.5,
          holesArea: 749.5,
          holesCount: 2,
          holeIds: ['H1', 'H2'],
          outerPerimeter: 320,
          holesPerimeter: 112.4,
          totalCutPerimeter: 432.4,
        },
      })
    );

    const region = screen.getByRole('region', { name: 'Inquiry Readout' });
    expect(region).toBeInTheDocument();
    expect(screen.getByText(/5250\.50 mm²/)).toBeInTheDocument();
    expect(screen.getByText(/432\.40 mm/)).toBeInTheDocument();

    for (const label of ['Quick', 'Distance', 'Area', 'Radius', 'LIST', 'ID']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Area' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Distance' }));
    expect(onModeChange).toHaveBeenCalledWith('distance');

    fireEvent.click(screen.getByRole('button', { name: 'Đóng (Esc)' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('auditOverkill (F-CNC-OVERKILL-CLEANUP)', () => {
  it('validates tolerance bounds [1e-7, 10] mm', () => {
    expect(() => auditOverkill([], { tolerance: 0 })).toThrow(/1e-7/);
    expect(() => auditOverkill([], { tolerance: -0.01 })).toThrow(/1e-7/);
    expect(() => auditOverkill([], { tolerance: 10.1 })).toThrow(/10/);
    expect(() => auditOverkill([], { tolerance: Number.NaN })).toThrow();
  });

  it('removes micro-entities, deduplicates polyline vertices, removes exact/reversed duplicates, merges collinear lines, and preserves locked entities', () => {
    const entities: CADEntity[] = [
      // Base line + reversed duplicate + collinear overlapping + collinear end-to-end
      makeLine('L_BASE', 0, 0, 50, 0),
      makeLine('L_DUP_REV', 50, 0.002, 0, 0), // reversed duplicate within 0.01 mm
      makeLine('L_OVERLAP', 30, 0, 80, 0), // collinear overlapping
      makeLine('L_CHAIN', 80, 0, 120, 0), // collinear end-to-end
      makeLine('L_GAP', 140, 0, 180, 0), // collinear but 20mm gap -> MUST NOT merge
      // Micro line (0.005 mm <= 0.01 mm tolerance)
      makeLine('L_MICRO', 5, 5, 5.005, 5),
      // Duplicate circle & distinct-layer circle
      makeCircle('C1', 50, 50, 15, { layer: 'CUT' }),
      makeCircle('C1_DUP', 50.004, 50, 15.002, { layer: 'CUT' }),
      makeCircle('C1_ETCH', 50, 50, 15, { layer: 'ETCH' }),
      // Duplicate arc
      makeArc('A1', 0, 30, 10, 0, Math.PI / 2),
      makeArc('A1_DUP', 0, 30, 10, 0, Math.PI / 2),
      // Polyline with duplicate consecutive vertex + duplicate rotated closed polyline
      makePoly(
        'P1',
        [
          { x: 0, y: 100 },
          { x: 0.001, y: 100 }, // coincident duplicate vertex
          { x: 20, y: 100 },
          { x: 20, y: 120 },
        ],
        true
      ),
      makePoly(
        'P1_DUP_ROT',
        [
          { x: 20, y: 100 },
          { x: 20, y: 120 },
          { x: 0, y: 100 },
        ],
        true
      ),
      // Locked duplicate line — MUST stay untouched and counted in skippedLockedCount!
      makeLine('L_LOCKED', 0, 0, 50, 0, { locked: true }),
    ];

    const snapshot = structuredClone(entities);
    const audit = auditOverkill(entities, { tolerance: 0.01 });

    // Non-mutating guarantee
    expect(entities).toEqual(snapshot);

    expect(audit.beforeCount).toBe(14);
    expect(audit.skippedLockedCount).toBe(1);
    expect(audit.microRemovedCount).toBe(1); // L_MICRO
    expect(audit.duplicateCount).toBe(4); // L_DUP_REV, C1_DUP, A1_DUP, P1_DUP_ROT
    expect(audit.collinearMergedCount).toBe(2); // L_OVERLAP, L_CHAIN
    expect(audit.polylineVerticesCleaned).toBe(1); // coincident vertex on P1
    expect(audit.removedCount).toBe(7);
    expect(audit.afterCount).toBe(7);
    expect(audit.redundantEntityIds).toHaveLength(7);

    // Merged line spans 0 -> 120
    const merged = audit.afterEntities.find(e => e.id === 'L_BASE') as LineEntity;
    expect(merged.start).toEqual({ x: 0, y: 0 });
    expect(merged.end).toEqual({ x: 120, y: 0 });

    // Gap line untouched
    expect(audit.afterEntities.some(e => e.id === 'L_GAP')).toBe(true);
    // Distinct layer circle kept when ignoreLayer is false
    expect(audit.afterEntities.some(e => e.id === 'C1_ETCH')).toBe(true);
    // Locked entity preserved untouched
    expect(audit.afterEntities.find(e => e.id === 'L_LOCKED')).toBe(entities[entities.length - 1]);
    // Cleaned polyline has 3 vertices
    const cleanedPoly = audit.afterEntities.find(e => e.id === 'P1') as PolylineEntity;
    expect(cleanedPoly.vertices).toHaveLength(3);

    // With ignoreLayer: true, C1_ETCH is also removed as duplicate of C1!
    const ignoreLayerAudit = auditOverkill(entities, { tolerance: 0.01, ignoreLayer: true });
    expect(ignoreLayerAudit.duplicateCount).toBe(5);
    expect(ignoreLayerAudit.afterEntities.some(e => e.id === 'C1_ETCH')).toBe(false);
  });

  it('respects ignoreColor, ignoreLineType, and ignoreLineWeight property masks', () => {
    const l1 = makeLine('L1', 0, 0, 40, 0, {
      color: '#ff0000',
      lineType: 'Continuous',
      lineWeight: '0.25',
    });
    const l2 = makeLine('L2', 0, 0, 40, 0, {
      color: '#00ff00',
      lineType: 'Dashed',
      lineWeight: '0.50',
    });

    expect(auditOverkill([l1, l2], { tolerance: 0.001 }).removedCount).toBe(0);
    expect(
      auditOverkill([l1, l2], {
        tolerance: 0.001,
        ignoreColor: true,
        ignoreLineType: true,
        ignoreLineWeight: true,
      }).duplicateCount
    ).toBe(1);
  });
});

describe('OverkillDialog UI', () => {
  it('supports presets, ignore checkboxes, staged Preview breakdown, and atomic Apply / 0-issue no-op', () => {
    const onPreview = vi.fn<(audit: OverkillAuditResult, options: OverkillOptions) => void>();
    const onApply = vi.fn<(audit: OverkillAuditResult, options: OverkillOptions) => void>();
    const onClose = vi.fn();

    const entities: CADEntity[] = [
      makeLine('L1', 0, 0, 50, 0, { layer: 'CUT' }),
      makeLine('L2', 50, 0, 0, 0, { layer: 'ETCH' }),
    ];

    render(
      createElement(OverkillDialog, {
        entities,
        onPreview,
        onApply,
        onClose,
      })
    );

    expect(screen.getByRole('dialog', { name: 'CNC Overkill Cleanup' })).toBeInTheDocument();
    const applyBtn = screen.getByRole('button', { name: 'Làm sạch (Apply)' });
    expect(applyBtn).toBeDisabled();

    // Preset button sets 0.0001 mm Exact CAD
    fireEvent.click(screen.getByRole('button', { name: '0.0001 mm Exact CAD' }));
    expect(screen.getByRole('textbox', { name: 'Tolerance (mm)' })).toHaveValue('0.0001');

    // Preview with default ignoreLayer=false finds 0 issues -> Apply exits cleanly without calling onApply
    fireEvent.click(screen.getByRole('button', { name: 'Quét kiểm tra (Preview)' }));
    expect(screen.getByText(/Trước → Sau: 2 → 2/)).toBeInTheDocument();
    expect(applyBtn).toBeEnabled();
    fireEvent.click(applyBtn);
    expect(onApply).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);

    // Enable Ignore Layer checkbox -> invalidates preview until re-scanned, then detects 1 duplicate
    fireEvent.click(screen.getByRole('checkbox', { name: 'Layer' }));
    expect(applyBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '0.01 mm CNC Import' }));
    fireEvent.click(screen.getByRole('button', { name: 'Quét kiểm tra (Preview)' }));
    expect(screen.getByText(/Trước → Sau: 2 → 1/)).toBeInTheDocument();
    expect(onPreview).toHaveBeenCalledTimes(2);

    fireEvent.click(applyBtn);
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0][0].duplicateCount).toBe(1);
    expect(onApply.mock.calls[0][1]).toMatchObject({ tolerance: 0.01, ignoreLayer: true });
  });
});
