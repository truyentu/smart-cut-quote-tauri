import { webcrypto } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CADEntity,
  CircleEntity,
  LineEntity,
  PolylineEntity,
} from '../../../lib/dxf-editor/types';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { cadIsDirty, getCadWorkspace, resetCadDrawing } from '../workspaceSession';
import { documentFingerprint } from '../quoteBridge';
import { asAnyCadEntity, type EllipseCadEntity, type RayCadEntity, type SplineCadEntity, type XLineCadEntity } from '../cadEntities';
import { isFullEllipse, pointToSplineDistance } from '../ellipseSplineGeometry';
import { pickEntity, regionEntities } from '../pointerSelection';
import { pointSnap } from '../pointSnap';
import { fitCadCamera } from '../viewportCamera';
import MiniCad from '../../../pages/MiniCad';

vi.stubGlobal('crypto', webcrypto);

// Mock Konva rendering primitives only; preserve full production stage handlers, session, store, and overlays.
vi.mock('react-konva', () => {
  const ShapeNode = (props: any) => {
    const arcs: unknown[] = [];
    if (typeof props.sceneFunc === 'function') {
      props.sceneFunc(
        {
          beginPath() {},
          moveTo() {},
          lineTo() {},
          closePath() {},
          arc: (...args: unknown[]) => {
            arcs.push(args);
          },
          strokeShape() {},
        },
        {},
      );
    }
    return (
      <span
        data-testid={props.id || undefined}
        data-stroke={props.stroke}
        data-fill={props.fill}
        data-dash={props.dash ? JSON.stringify(props.dash) : undefined}
        data-points={props.points ? JSON.stringify(props.points) : undefined}
        data-closed={props.closed !== undefined ? String(props.closed) : undefined}
        data-arcs={arcs.length ? JSON.stringify(arcs) : undefined}
      >
        {props.children}
      </span>
    );
  };
  return {
    Stage: ({ children, onMouseDown, onMouseMove, onMouseUp, onMouseLeave }: any) => {
      const makeEvt = (e: any) => ({
        evt: e.nativeEvent,
        target: {
          id: () => e.target?.id,
          getStage: () => ({
            getPointerPosition: () => ({ x: e.clientX, y: e.clientY }),
          }),
        },
      });
      return (
        <div
          data-testid="stage"
          onMouseDown={e => onMouseDown?.(makeEvt(e))}
          onMouseMove={e => onMouseMove?.(makeEvt(e))}
          onMouseUp={e => onMouseUp?.(makeEvt(e))}
          onMouseLeave={onMouseLeave}
        >
          {children}
        </div>
      );
    },
    Layer: ShapeNode,
    Line: ShapeNode,
    Circle: ShapeNode,
    Rect: ShapeNode,
    Group: ShapeNode,
    RegularPolygon: ShapeNode,
    Shape: ShapeNode,
  };
});

const store = () => useEditorStore.getState();
const session = () => getCadWorkspace().controller;
const cmdInput = () => screen.getByRole('textbox', { name: 'CAD command' });

const base = {
  layer: '0',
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
  extra: Partial<LineEntity & { lineType?: string; lineWeight?: string }> = {},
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
  extra: Partial<CircleEntity & { lineType?: string; lineWeight?: string }> = {},
): CircleEntity => ({
  id,
  type: 'CIRCLE',
  center: { x: cx, y: cy },
  radius,
  ...base,
  ...extra,
});

const makePoly = (
  id: string,
  vertices: PolylineEntity['vertices'],
  closed = true,
  extra: Partial<PolylineEntity> = {},
): PolylineEntity => ({
  id,
  type: 'POLYLINE',
  vertices,
  closed,
  ...base,
  ...extra,
});

function mountWith(entities: CADEntity[] = []) {
  render(
    <MemoryRouter>
      <MiniCad />
    </MemoryRouter>,
  );
  act(() => {
    store().setCamera({ x: 0, y: 0, zoom: 1 });
    getCadWorkspace().baseline = documentFingerprint(entities);
    store().setEntities(entities);
  });
}

function submitCmd(text: string) {
  fireEvent.change(cmdInput(), { target: { value: text } });
  fireEvent.submit(cmdInput().closest('form')!);
}

function worldToClient(x: number, y: number) {
  const cam = store().camera;
  return { clientX: (x - cam.x) * cam.zoom, clientY: 480 - (y - cam.y) * cam.zoom };
}

function clickWorld(x: number, y: number, shiftKey = false) {
  const pt = worldToClient(x, y);
  fireEvent.mouseDown(screen.getByTestId('stage'), { button: 0, ...pt, shiftKey });
  fireEvent.mouseUp(screen.getByTestId('stage'), { button: 0, ...pt, shiftKey });
}

beforeEach(() => {
  store().reset();
  resetCadDrawing();
  store().updateSettings({ showGrid: false, snapEnabled: false });
});

afterEach(cleanup);

describe('CAD-PATTERN-DRAW-B01 Pack 3 Integration (Contracts #14..#20)', () => {
  it('Contract #14 (F-ARRAY-RECT): rejects >1000 cap & locked entities preserving Redo, previews ghosts in #38bdf8, and commits 4×3 grid in 1 atomic Undo', () => {
    const hole = makeCircle('H1', 20, 20, 5, { color: '#00ff00', lineType: 'Dashed' });
    const lockedLine = makeLine('L_LOCK', 0, 0, 50, 0, { locked: true });
    mountWith([hole, lockedLine]);

    // Seed Undo/Redo stack to verify rejected array operations NEVER clear Redo or dirty document
    submitCmd('CIRCLE');
    submitCmd('200,200');
    submitCmd('6');
    submitCmd('UNDO');
    const savedRedo = store().redoStack;
    expect(savedRedo).toHaveLength(1);
    expect(cadIsDirty()).toBe(false);

    // Reject locked entity without touching Redo
    act(() => store().setSelection(['L_LOCK']));
    submitCmd('AR');
    const panel = screen.getByRole('region', { name: 'Rectangular Array' });
    expect(within(panel).getByRole('alert')).toHaveTextContent(/khóa/);
    expect(store().redoStack).toBe(savedRedo);
    expect(cadIsDirty()).toBe(false);

    // Select valid hole -> live 4x3 preview produces 11 sky-blue (#38bdf8) ghosts without mutating store
    act(() => store().setSelection(['H1']));
    expect(screen.getByTestId('array-preview-0')).toHaveAttribute('data-stroke', '#38bdf8');
    expect(screen.getByTestId('array-preview-10')).toHaveAttribute('data-stroke', '#38bdf8');
    expect(store().entities.size).toBe(2);
    expect(store().undoStack).toHaveLength(0);

    // Safety cap rejection (50 × 25 = 1250 > 1000) preserves Redo and clears preview
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Columns' }), { target: { value: '50' } });
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Rows' }), { target: { value: '25' } });
    expect(within(panel).getByRole('alert')).toHaveTextContent(/1000/);
    expect(within(panel).getByRole('button', { name: 'Áp dụng Array' })).toBeDisabled();
    expect(screen.queryByTestId('array-preview-0')).not.toBeInTheDocument();
    expect(store().redoStack).toBe(savedRedo);
    expect(cadIsDirty()).toBe(false);

    // Valid 4×3 grid (ΔX = 20, ΔY = 16) commits 11 independent clones in 1 atomic Undo
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Columns' }), { target: { value: '4' } });
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Rows' }), { target: { value: '3' } });
    fireEvent.change(within(panel).getByRole('textbox', { name: 'ΔX (mm)' }), { target: { value: '20' } });
    fireEvent.change(within(panel).getByRole('textbox', { name: 'ΔY (mm)' }), { target: { value: '16' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Áp dụng Array' }));

    expect(session().getSnapshot().tool).toBe('select');
    expect(store().undoStack).toHaveLength(1);
    const circles = store().getEntitiesArray().filter((e): e is CircleEntity => e.type === 'CIRCLE');
    expect(circles).toHaveLength(12);
    // Verify top-right corner copy at (20 + 3*20, 20 + 2*16) = (80, 52) preserves style
    expect(
      circles.some(
        c =>
          Math.abs(c.center.x - 80) < 1e-6 &&
          Math.abs(c.center.y - 52) < 1e-6 &&
          c.color === '#00ff00' &&
          (c as { lineType?: string }).lineType === 'Dashed',
      ),
    ).toBe(true);

    // 1 atomic Undo removes all 11 copies; Redo restores all 11 copies
    submitCmd('UNDO');
    expect(store().getEntitiesArray().filter(e => e.type === 'CIRCLE')).toHaveLength(1);
    expect(cadIsDirty()).toBe(false);
    submitCmd('REDO');
    expect(store().getEntitiesArray().filter(e => e.type === 'CIRCLE')).toHaveLength(12);
  });

  it('Contract #15 (F-ARRAY-POLAR): generates 360° Rotate=ON radial copies and 180° Rotate=OFF orbiting copies with Pick Center', () => {
    const spoke = makeLine('SPOKE', 40, 0, 60, 0);
    mountWith([spoke]);

    // 1. 6-item 360° Polar Array with Rotate Items = ON around (0, 0) via Pick Center
    act(() => store().setSelection(['SPOKE']));
    submitCmd('ARRAYPOLAR');
    const panel = screen.getByRole('region', { name: 'Polar Array' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Pick Center' }));
    clickWorld(0, 0);
    expect(within(panel).getByRole('textbox', { name: 'Center X,Y' })).toHaveValue('0,0');
    expect(screen.getByTestId('polar-array-center')).toHaveAttribute('data-stroke', '#38bdf8');
    expect(screen.getByTestId('array-preview-0')).toHaveAttribute('data-stroke', '#38bdf8');

    fireEvent.click(within(panel).getByRole('button', { name: 'Áp dụng Array' }));
    expect(store().undoStack).toHaveLength(1);
    const rotatedLines = store().getEntitiesArray().filter((e): e is LineEntity => e.type === 'LINE');
    expect(rotatedLines).toHaveLength(6);
    // Copy at 180° should lie along negative X axis: (-40, 0) -> (-60, 0)
    expect(
      rotatedLines.some(
        l =>
          Math.abs(l.start.x - -40) < 1e-5 &&
          Math.abs(l.start.y) < 1e-5 &&
          Math.abs(l.end.x - -60) < 1e-5 &&
          Math.abs(l.end.y) < 1e-5,
      ),
    ).toBe(true);

    // Undo and verify Rotate Items = OFF over 180° with 5 items (step = 45°)
    submitCmd('UNDO');
    expect(store().entities.size).toBe(1);
    act(() => store().setSelection(['SPOKE']));
    fireEvent.click(screen.getByRole('button', { name: 'Polar Array' }));
    const panel2 = screen.getByRole('region', { name: 'Polar Array' });
    fireEvent.change(within(panel2).getByRole('textbox', { name: 'Center X,Y' }), { target: { value: '0,0' } });
    fireEvent.change(within(panel2).getByRole('textbox', { name: 'Items' }), { target: { value: '5' } });
    fireEvent.change(within(panel2).getByRole('textbox', { name: 'Fill Angle (deg)' }), { target: { value: '180' } });
    fireEvent.click(within(panel2).getByRole('checkbox', { name: 'Rotate Items' }));
    fireEvent.click(within(panel2).getByRole('button', { name: 'Áp dụng Array' }));

    const nonRotLines = store().getEntitiesArray().filter((e): e is LineEntity => e.type === 'LINE');
    expect(nonRotLines).toHaveLength(5);
    // Every copy stays strictly horizontal (dy = 0, dx = +20), while midpoint orbits radius 50 to (0, 50) at 90° and (-50, 0) at 180°
    for (const l of nonRotLines) {
      expect(l.end.x - l.start.x).toBeCloseTo(20, 5);
      expect(l.end.y - l.start.y).toBeCloseTo(0, 5);
    }
    expect(
      nonRotLines.some(
        l => Math.abs((l.start.x + l.end.x) / 2 - 0) < 1e-5 && Math.abs((l.start.y + l.end.y) / 2 - 50) < 1e-5,
      ),
    ).toBe(true);
    expect(
      nonRotLines.some(
        l => Math.abs((l.start.x + l.end.x) / 2 - -50) < 1e-5 && Math.abs((l.start.y + l.end.y) / 2 - 0) < 1e-5,
      ),
    ).toBe(true);
  });

  it('Contract #16 (F-POLYGON-REGULAR): authors Circumscribed AF=16 hex and 2-Point Edge pentagon as closed LWPOLYLINEs', () => {
    mountWith([]);

    // 1. Circumscribed AF = 16 mm (apothem R_af = 8 mm) Hexagon via POL alias + panel
    submitCmd('POL');
    const panel = screen.getByRole('region', { name: 'Regular Polygon' });
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Sides (3..1024)' }), { target: { value: '6' } });
    fireEvent.change(within(panel).getByRole('combobox', { name: 'Polygon mode' }), { target: { value: 'circumscribed' } });
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Radius / AF÷2 (mm)' }), { target: { value: '8' } });
    submitCmd('20,20');
    fireEvent.click(within(panel).getByRole('button', { name: 'Tạo Polygon' }));

    expect(store().undoStack).toHaveLength(1);
    const hex = store().getEntitiesArray()[0] as PolylineEntity;
    expect(hex.type).toBe('POLYLINE');
    expect(hex.closed).toBe(true);
    expect(hex.vertices).toHaveLength(6);
    // Across-flats X span: flat midpoint normals at 0° & 180° -> maxX - minX === 2 * 8 = 16 mm
    const xs = hex.vertices.map(v => v.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(16, 6);
    // Circumradius = 8 / cos(30°)
    const expectedRv = 8 / Math.cos(Math.PI / 6);
    for (const v of hex.vertices) {
      expect(Math.hypot(v.x - 20, v.y - 20)).toBeCloseTo(expectedRv, 6);
    }

    // 2. 2-Point Edge Pentagon (N = 5) from (0,0) -> (20,0) via command line E sub-mode
    submitCmd('POL');
    submitCmd('5');
    submitCmd('E');
    submitCmd('0,0');
    submitCmd('20,0');

    expect(store().undoStack).toHaveLength(2);
    const pent = store().getEntitiesArray()[1] as PolylineEntity;
    expect(pent.type).toBe('POLYLINE');
    expect(pent.closed).toBe(true);
    expect(pent.vertices).toHaveLength(5);
    for (let i = 0; i < 5; i++) {
      const a = pent.vertices[i];
      const b = pent.vertices[(i + 1) % 5];
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(20, 6);
    }

    submitCmd('UNDO');
    expect(store().entities.size).toBe(1);
    submitCmd('REDO');
    expect(store().entities.size).toBe(2);
  });

  it('Contract #17 (F-ELLIPSE-ANALYTIC): normalizes r2 > r1 to DXF majorAxis/ratio, renders, snaps, fits camera, and creates Elliptical Arc', () => {
    mountWith([]);

    // 1. Center mode with r1 = 15 along +X and r2 = 30 (> r1!) -> majorAxis rotates +90° to (0, 30), ratio = 0.5
    submitCmd('EL');
    expect(screen.getByRole('region', { name: 'Analytic Ellipse' })).toBeInTheDocument();
    submitCmd('50,50');
    submitCmd('65,50');
    submitCmd('30');

    expect(store().undoStack).toHaveLength(1);
    const fullEl = asAnyCadEntity(store().getEntitiesArray()[0]) as EllipseCadEntity;
    expect(fullEl.type).toBe('ELLIPSE');
    expect(fullEl.center).toEqual({ x: 50, y: 50 });
    expect(fullEl.majorAxis.x).toBeCloseTo(0, 6);
    expect(fullEl.majorAxis.y).toBeCloseTo(30, 6);
    expect(fullEl.ratio).toBeCloseTo(0.5, 6);
    expect(isFullEllipse(fullEl)).toBe(true);

    // Canvas renders sampled <Line>, picking hits rim at (65, 50), OSNAP snaps quadrant (50, 80) & center (50, 50), fitCadCamera frames it
    expect(screen.getByTestId(fullEl.id)).toHaveAttribute('data-closed', 'true');
    expect(pickEntity(store().getEntitiesArray(), { x: 65, y: 50 }, 1)).toBe(fullEl.id);
    const quadSnap = pointSnap({ x: 50, y: 81 }, store().getEntitiesArray(), 1, ['quadrant']);
    expect(quadSnap?.type).toBe('quadrant');
    expect(quadSnap?.point.x).toBeCloseTo(50, 5);
    expect(quadSnap?.point.y).toBeCloseTo(80, 5);
    const cam = fitCadCamera(store().entities.values(), 640, 480);
    expect(cam).not.toBeNull();

    // Selecting ellipse renders Cold Grips & Inspector geometry readout
    act(() => store().setSelection([fullEl.id]));
    expect(screen.getByTestId(`${fullEl.id}:center`)).toHaveAttribute('data-fill', '#2563eb');
    expect(screen.getByText('30 / 15')).toBeInTheDocument();

    // 2. Axis-End 240° Elliptical Arc
    fireEvent.click(screen.getByRole('button', { name: 'Ellipse' }));
    const panel = screen.getByRole('region', { name: 'Analytic Ellipse' });
    fireEvent.change(within(panel).getByRole('combobox', { name: 'Ellipse mode' }), { target: { value: 'axisEnd' } });
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Elliptical Arc' }));
    submitCmd('100,50');
    submitCmd('140,50');
    submitCmd('10');

    expect(store().undoStack).toHaveLength(2);
    const arcEl = asAnyCadEntity(store().getEntitiesArray()[1]) as EllipseCadEntity;
    expect(arcEl.type).toBe('ELLIPSE');
    expect(isFullEllipse(arcEl)).toBe(false);
    expect(arcEl.center).toEqual({ x: 120, y: 50 });
    expect(arcEl.ratio).toBeCloseTo(0.5, 6);
    expect(screen.getByTestId(arcEl.id)).toHaveAttribute('data-closed', 'false');
  });

  it('Contract #18 (F-SPLINE-FIT-CV): authors Fit Points and closed CV degree-3 splines, renders selection control polygon, and supports Hot Grip stretch', () => {
    mountWith([]);

    // 1. Open Fit Points Spline with U (undo last point) + Enter finish
    submitCmd('SPL');
    const panel = screen.getByRole('region', { name: 'Cubic Spline' });
    submitCmd('0,0');
    submitCmd('20,30');
    submitCmd('50,10');
    submitCmd('99,99');
    submitCmd('U');
    submitCmd('80,35');
    fireEvent.click(within(panel).getByRole('button', { name: 'Hoàn tất Spline (Enter)' }));

    expect(store().undoStack).toHaveLength(1);
    const fitSpl = asAnyCadEntity(store().getEntitiesArray()[0]) as SplineCadEntity;
    expect(fitSpl.type).toBe('SPLINE');
    expect(fitSpl.degree).toBe(3);
    expect(fitSpl.closed).toBe(false);
    expect(fitSpl.fitPoints).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 30 },
      { x: 50, y: 10 },
      { x: 80, y: 35 },
    ]);
    // Exact interpolation through every fit point
    for (const fp of fitSpl.fitPoints!) {
      expect(pointToSplineDistance(fp, fitSpl).distance).toBeLessThan(1e-5);
    }

    // Selecting spline shows dashed control/fit polygon + vertex cold grips, and Hot Grip stretch moves fitPoint[1]
    act(() => store().setSelection([fitSpl.id]));
    expect(screen.getByTestId(`${fitSpl.id}-control-polygon`)).toBeInTheDocument();
    expect(screen.getByTestId(`${fitSpl.id}:vertex:1`)).toHaveAttribute('data-fill', '#2563eb');
    clickWorld(20, 30);
    submitCmd('25,45');
    const stretched = asAnyCadEntity(store().entities.get(fitSpl.id)!) as SplineCadEntity;
    expect(stretched.fitPoints?.[1]).toEqual({ x: 25, y: 45 });

    // 2. Closed Control-Vertices (CV) Spline committed via Spacebar
    fireEvent.click(screen.getByRole('button', { name: 'Spline' }));
    const panel2 = screen.getByRole('region', { name: 'Cubic Spline' });
    fireEvent.change(within(panel2).getByRole('combobox', { name: 'Spline method' }), { target: { value: 'cv' } });
    fireEvent.click(within(panel2).getByRole('checkbox', { name: 'Closed spline' }));
    submitCmd('120,0');
    submitCmd('160,0');
    submitCmd('160,40');
    submitCmd('120,40');
    fireEvent.keyDown(cmdInput(), { key: ' ' });

    const cvSpl = asAnyCadEntity(store().getEntitiesArray()[1]) as SplineCadEntity;
    expect(cvSpl.type).toBe('SPLINE');
    expect(cvSpl.degree).toBe(3);
    expect(cvSpl.closed).toBe(true);
    expect(cvSpl.fitPoints).toBeUndefined();
    expect(cvSpl.controlPoints).toHaveLength(4);
  });

  it('Contract #19 (F-PLINE-ARC-SLOT): mixes PLINE Line/Arc bulge segments, creates oblong SLOT, and integrates with Net Area hole subtraction', () => {
    // Outer 100×60 plate for Net Area subtraction verification
    const plate = makePoly('PLATE', [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 60 },
      { x: 0, y: 60 },
    ]);
    mountWith([plate]);

    // 1. PLINE mixing Line -> Arc (A) -> Line (L) -> Arc (A) + Close (C)
    submitCmd('PLINE');
    expect(screen.getByRole('region', { name: 'Polyline Sub-Mode' })).toBeInTheDocument();
    submitCmd('120,0');
    submitCmd('160,0');
    submitCmd('A');
    submitCmd('160,20'); // Tangent CCW semicircle bulge = +1!
    submitCmd('L');
    submitCmd('120,20');
    submitCmd('A');
    submitCmd('C');

    const pline = store().getEntitiesArray().find(e => e.id !== 'PLATE') as PolylineEntity;
    expect(pline.type).toBe('POLYLINE');
    expect(pline.closed).toBe(true);
    expect(pline.vertices[1].bulge).toBeCloseTo(1, 6);
    expect(pline.vertices[3].bulge).toBeCloseTo(1, 6);
    expect(screen.getByTestId(pline.id).getAttribute('data-arcs')).toBeTruthy();

    // 2. SLOT inside the 100×60 plate: Center (50, 30), L_cc = 24, W = 10, Angle = 30°
    submitCmd('SLOT');
    const slotPanel = screen.getByRole('region', { name: 'Oblong Slot' });
    fireEvent.change(within(slotPanel).getByRole('textbox', { name: 'Length (mm)' }), { target: { value: '24' } });
    fireEvent.change(within(slotPanel).getByRole('textbox', { name: 'Width (mm)' }), { target: { value: '10' } });
    fireEvent.change(within(slotPanel).getByRole('textbox', { name: 'Angle (deg)' }), { target: { value: '30' } });
    fireEvent.change(within(slotPanel).getByRole('textbox', { name: 'Slot Center X,Y' }), { target: { value: '50,30' } });
    fireEvent.click(within(slotPanel).getByRole('button', { name: 'Tạo Slot' }));

    const slot = store().getEntitiesArray().find(e => e.id !== 'PLATE' && e.id !== pline.id) as PolylineEntity;
    expect(slot.type).toBe('POLYLINE');
    expect(slot.closed).toBe(true);
    expect(slot.vertices).toHaveLength(4);
    expect(slot.vertices.map(v => v.bulge ?? 0)).toEqual([0, 1, 0, 1]);

    // 3. Verify Pack 2 Net Area subtracts exact oblong slot area (24*10 + π*5² ≈ 318.54 -> Net ≈ 5681.46 mm²)
    submitCmd('AA');
    clickWorld(10, 10);
    const inquiry = screen.getByRole('region', { name: 'Inquiry Readout' });
    const expectedNet = 6000 - (24 * 10 + Math.PI * 25);
    expect(within(inquiry).getByText(`${expectedNet.toFixed(2)} mm²`)).toBeInTheDocument();
  });

  it('Contract #20 (F-XLINE-RAY-CONSTRUCT): isolates [NON-CUT] guides from CNC parts & Window select, supports OSNAP/cutting, and promotes XLINE → RAY → LINE via TRIM', () => {
    const leftWall = makeLine('W_LEFT', 10, 0, 10, 60);
    const rightWall = makeLine('W_RIGHT', 70, 0, 70, 60);
    const closedPart = makeCircle('PART_C', 160, 100, 15);
    mountWith([leftWall, rightWall, closedPart]);

    // 1. Author horizontal XLINE at y = 20 via XL -> H -> 0,20, and vertical RAY at x = 40 via RAY -> 40,0 -> 40,10
    submitCmd('XL');
    submitCmd('H');
    submitCmd('0,20');
    submitCmd('RAY');
    submitCmd('40,0');
    submitCmd('40,10');

    const xline = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .find((e): e is XLineCadEntity => e.type === 'XLINE')!;
    const ray = store()
      .getEntitiesArray()
      .map(asAnyCadEntity)
      .find((e): e is RayCadEntity => e.type === 'RAY')!;
    expect(xline.cncIntent).toBe('non-cut');
    expect(ray.cncIntent).toBe('non-cut');

    // Inspector CNC inventory readout separates [CUT: 3 · NON-CUT: 2]
    expect(screen.getByLabelText('CNC cut inventory')).toHaveTextContent('[CUT: 3 · NON-CUT: 2]');

    // Infinite guides are NEVER matched by Window selection (end.x >= start.x), ONLY Crossing (end.x < start.x)
    expect(regionEntities(store().getEntitiesArray(), { x: -100, y: -100 }, { x: 200, y: 200 })).not.toContain(xline.id);
    expect(regionEntities(store().getEntitiesArray(), { x: -100, y: -100 }, { x: 200, y: 200 })).not.toContain(ray.id);
    expect(regionEntities(store().getEntitiesArray(), { x: 50, y: 30 }, { x: 30, y: 10 })).toContain(xline.id);
    expect(regionEntities(store().getEntitiesArray(), { x: 50, y: 30 }, { x: 30, y: 10 })).toContain(ray.id);

    // OSNAP INT finds exact XLINE × RAY crossing at (40, 20), and fitCadCamera ignores infinite guides
    const intSnap = pointSnap({ x: 41, y: 21 }, store().getEntitiesArray(), 1, ['intersection']);
    expect(intSnap?.type).toBe('intersection');
    expect(intSnap?.point.x).toBeCloseTo(40, 5);
    expect(intSnap?.point.y).toBeCloseTo(20, 5);
    expect(fitCadCamera([xline as unknown as CADEntity, ray as unknown as CADEntity], 640, 480)).toBeNull();

    // 2. TRIM Promotion Lifecycle: Stage 1 trims left tail of XLINE (-∞, 10) -> promotes to RAY ([NON-CUT])
    submitCmd('TR');
    fireEvent.change(screen.getByRole('combobox', { name: 'Modify target' }), { target: { value: xline.id } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Modify pick (mm)' }), { target: { value: '0,20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận Modify' }));

    const stage1 = asAnyCadEntity(store().entities.get(xline.id)!) as RayCadEntity;
    expect(stage1.type).toBe('RAY');
    expect(stage1.origin).toEqual({ x: 10, y: 20 });
    expect(stage1.direction).toEqual({ x: 1, y: 0 });
    expect(stage1.cncIntent).toBe('non-cut');
    expect(screen.getByLabelText('CNC cut inventory')).toHaveTextContent('[CUT: 3 · NON-CUT: 2]');

    // Stage 2 trims right infinite tail of that RAY (70, +∞) -> promotes to finite LINE ([CUT]!)
    fireEvent.change(screen.getByRole('combobox', { name: 'Modify target' }), { target: { value: xline.id } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Modify pick (mm)' }), { target: { value: '85,20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận Modify' }));

    const stage2 = asAnyCadEntity(store().entities.get(xline.id)!) as LineEntity & { cncIntent?: string };
    expect(stage2.type).toBe('LINE');
    expect(stage2.start).toEqual({ x: 10, y: 20 });
    expect(stage2.end).toEqual({ x: 70, y: 20 });
    expect(stage2.cncIntent).toBe('cut');
    expect(screen.getByLabelText('CNC cut inventory')).toHaveTextContent('[CUT: 4 · NON-CUT: 1]');

    // 3. Using RAY as cutting boundary trims finite line W_LEFT? Let's trim a horizontal line across RAY at x=40!
    fireEvent.keyDown(cmdInput(), { key: 'Escape' });
    submitCmd('TR');
    fireEvent.change(screen.getByRole('combobox', { name: 'Modify target' }), { target: { value: xline.id } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Modify pick (mm)' }), { target: { value: '55,20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận Modify' }));
    const trimmedByRay = store().entities.get(xline.id) as LineEntity;
    expect(trimmedByRay.start).toEqual({ x: 10, y: 20 });
    expect(trimmedByRay.end).toEqual({ x: 40, y: 20 });

    // 4. Verify reviewParts() ("Kiểm tra part") excludes infinite [NON-CUT] RAY cleanly when only closed cut geometry + RAY remain
    fireEvent.keyDown(cmdInput(), { key: 'Escape' });
    act(() => {
      store().setEntities([closedPart, ray as unknown as CADEntity]);
    });
    expect(screen.getByLabelText('CNC cut inventory')).toHaveTextContent('[CUT: 1 · NON-CUT: 1]');
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra part' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('1 part');
  });
});
