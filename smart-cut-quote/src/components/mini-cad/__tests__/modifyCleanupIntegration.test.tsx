import { webcrypto } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ArcEntity,
  CADEntity,
  CircleEntity,
  LineEntity,
  PolylineEntity,
  PolylineVertex,
} from '../../../lib/dxf-editor/types';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { cadIsDirty, getCadWorkspace, resetCadDrawing } from '../workspaceSession';
import { documentFingerprint } from '../quoteBridge';
import { pickEntity, regionEntities } from '../pointerSelection';
import MiniCad from '../../../pages/MiniCad';

vi.stubGlobal('crypto', webcrypto);

// Mock Konva rendering primitives only; capture Shape sceneFunc arc calls for bulged polylines.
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
        data-points={props.points ? JSON.stringify(props.points) : undefined}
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
  extra: Partial<LineEntity> = {},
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
  extra: Partial<CircleEntity> = {},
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
  extra: Partial<ArcEntity> = {},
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
  extra: Partial<PolylineEntity> = {},
): PolylineEntity => ({
  id,
  type: 'POLYLINE',
  vertices,
  closed,
  ...base,
  ...extra,
});

function mountWith(entities: CADEntity[]) {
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

function moveWorld(x: number, y: number) {
  fireEvent.mouseMove(screen.getByTestId('stage'), worldToClient(x, y));
}

beforeEach(() => {
  store().reset();
  resetCadDrawing();
  store().updateSettings({ showGrid: false, snapEnabled: false });
});

afterEach(cleanup);

describe('CAD-MODIFY-CLEANUP-B01 Pack 2 Integration (Contracts #7..#13)', () => {
  it('Contract #7 (F-FILLET-CORNER): rounds corner with R=12, Shift forces R=0 without overwriting R, and Polyline fillet renders bulged Shape', () => {
    const l1 = makeLine('L1', 0, 0, 80, 0);
    const l2 = makeLine('L2', 80, 0, 80, 60);
    // Non-touching corner for Shift R=0 override test
    const s1 = makeLine('S1', 120, 0, 160, 0);
    const s2 = makeLine('S2', 180, 20, 180, 60);
    const rect = makePoly(
      'RECT',
      [
        { x: 220, y: 0 },
        { x: 300, y: 0 },
        { x: 300, y: 60 },
        { x: 220, y: 60 },
      ],
      true,
    );
    mountWith([l1, l2, s1, s2, rect]);

    // Start FILLET via alias F and set radius R = 12 mm
    submitCmd('F');
    const radiusInput = screen.getByRole('textbox', { name: 'Fillet radius (mm)' });
    fireEvent.change(radiusInput, { target: { value: '12' } });

    // Pick L1 then L2 on canvas -> creates tangent ARC R=12 & trims L1, L2 in 1 atomic Undo step
    clickWorld(30, 0);
    clickWorld(80, 40);

    expect(store().undoStack).toHaveLength(1);
    const arcs = store().getEntitiesArray().filter((e): e is ArcEntity => e.type === 'ARC');
    expect(arcs).toHaveLength(1);
    expect(arcs[0].radius).toBeCloseTo(12, 6);
    expect(arcs[0].center.x).toBeCloseTo(68, 6);
    expect(arcs[0].center.y).toBeCloseTo(12, 6);
    const l1After = store().entities.get('L1') as LineEntity;
    const l2After = store().entities.get('L2') as LineEntity;
    expect(l1After.start.x).toBeCloseTo(0, 6);
    expect(l1After.start.y).toBeCloseTo(0, 6);
    expect(l1After.end.x).toBeCloseTo(68, 6);
    expect(l1After.end.y).toBeCloseTo(0, 6);
    expect(l2After.start.x).toBeCloseTo(80, 6);
    expect(l2After.start.y).toBeCloseTo(12, 6);
    expect(l2After.end.x).toBeCloseTo(80, 6);
    expect(l2After.end.y).toBeCloseTo(60, 6);

    // Shift-click on 2nd line forces R_eff = 0 sharp intersection (180, 0) WITHOUT overwriting stored R = 12!
    clickWorld(140, 0);
    clickWorld(180, 40, true);
    expect(store().undoStack).toHaveLength(2);
    expect(store().getEntitiesArray().filter(e => e.type === 'ARC')).toHaveLength(1);
    expect(store().entities.get('S1')).toMatchObject({ start: { x: 120, y: 0 }, end: { x: 180, y: 0 } });
    expect(store().entities.get('S2')).toMatchObject({ start: { x: 180, y: 0 }, end: { x: 180, y: 60 } });
    expect(screen.getByRole('textbox', { name: 'Fillet radius (mm)' })).toHaveValue('12');

    // Whole-Polyline Fillet rounds all 4 corners of RECT into a bulged POLYLINE rendered via Konva Shape sceneFunc
    act(() => store().setSelection(['RECT']));
    fireEvent.click(screen.getByRole('button', { name: 'Polyline' }));
    const filletedRect = store().entities.get('RECT') as PolylineEntity;
    expect(filletedRect.vertices.filter(v => v.bulge && Math.abs(v.bulge) > 1e-9)).toHaveLength(4);
    expect(screen.getByTestId('RECT').getAttribute('data-arcs')).toBeTruthy();

    // Exit tool and verify Undo/Redo
    fireEvent.keyDown(cmdInput(), { key: 'Escape' });
    submitCmd('UNDO');
    expect((store().entities.get('RECT') as PolylineEntity).vertices).toHaveLength(4);
    submitCmd('REDO');
    expect((store().entities.get('RECT') as PolylineEntity).vertices).toHaveLength(8);
  });

  it('Contract #8 (F-CHAMFER-BEVEL): bevels corner by asymmetric D1=16, D2=10 in pick order and supports Shift 0,0 sharp corner', () => {
    const l1 = makeLine('H', 0, 0, 100, 0);
    const l2 = makeLine('V', 100, 0, 100, 80);
    const s1 = makeLine('SH', 140, 0, 170, 0);
    const s2 = makeLine('SV', 190, 20, 190, 70);
    mountWith([l1, l2, s1, s2]);

    submitCmd('CHA');
    fireEvent.change(screen.getByRole('textbox', { name: 'Chamfer D1 (mm)' }), { target: { value: '16' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Chamfer D2 (mm)' }), { target: { value: '10' } });

    clickWorld(40, 0);
    clickWorld(100, 50);

    expect(store().undoStack).toHaveLength(1);
    expect(store().entities.get('H')).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 84, y: 0 } });
    expect(store().entities.get('V')).toMatchObject({ start: { x: 100, y: 10 }, end: { x: 100, y: 80 } });
    const bevel = store()
      .getEntitiesArray()
      .find(e => e.type === 'LINE' && !['H', 'V', 'SH', 'SV'].includes(e.id)) as LineEntity;
    expect(bevel).toBeDefined();
    expect(bevel.start).toEqual({ x: 84, y: 0 });
    expect(bevel.end).toEqual({ x: 100, y: 10 });

    // Shift-click on 2nd line forces sharp intersection (190, 0) while preserving D1=16, D2=10
    clickWorld(155, 0);
    clickWorld(190, 50, true);
    expect(store().entities.get('SH')).toMatchObject({ start: { x: 140, y: 0 }, end: { x: 190, y: 0 } });
    expect(store().entities.get('SV')).toMatchObject({ start: { x: 190, y: 0 }, end: { x: 190, y: 70 } });
    expect(screen.getByRole('textbox', { name: 'Chamfer D1 (mm)' })).toHaveValue('16');
    expect(screen.getByRole('textbox', { name: 'Chamfer D2 (mm)' })).toHaveValue('10');

    // Undo/Redo round-trip
    fireEvent.keyDown(cmdInput(), { key: 'Escape' });
    submitCmd('UNDO');
    submitCmd('UNDO');
    expect(store().entities.size).toBe(4);
    expect(cadIsDirty()).toBe(false);
    submitCmd('REDO');
    expect(store().entities.size).toBe(5);
  });

  it('Contract #9 (F-STRETCH-CROSSING): stretches right bracket edges and rigidly moves enclosed hole by +25 mm via crossing window + <0 + DDE', () => {
    const left = makeLine('LEFT', 0, 0, 0, 60);
    const bottom = makeLine('BOT', 0, 0, 100, 0);
    const top = makeLine('TOP', 0, 60, 100, 60);
    const right = makeLine('RIGHT', 100, 0, 100, 60);
    const hole = makeCircle('HOLE', 80, 30, 8);
    mountWith([left, bottom, top, right, hole]);

    submitCmd('S');
    expect(session().getSnapshot().tool).toBe('stretch');

    // Crossing window x=[65, 110], y=[-10, 70] encloses RIGHT & HOLE, crosses right ends of TOP & BOT
    submitCmd('65,-10');
    submitCmd('110,70');
    // Base point (100, 30), angle lock <0, DDE scalar 25 -> delta (+25, 0)
    submitCmd('100,30');
    submitCmd('<0');
    submitCmd('25');

    expect(session().getSnapshot().tool).toBe('select');
    expect(store().undoStack).toHaveLength(1);
    expect(store().entities.get('LEFT')).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 0, y: 60 } });
    expect(store().entities.get('BOT')).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 125, y: 0 } });
    expect(store().entities.get('TOP')).toMatchObject({ start: { x: 0, y: 60 }, end: { x: 125, y: 60 } });
    expect(store().entities.get('RIGHT')).toMatchObject({ start: { x: 125, y: 0 }, end: { x: 125, y: 60 } });
    expect(store().entities.get('HOLE')).toMatchObject({ center: { x: 105, y: 30 }, radius: 8 });

    // 1 atomic Undo restores entire bracket
    submitCmd('UNDO');
    expect(store().entities.get('BOT')).toMatchObject({ end: { x: 100, y: 0 } });
    expect(store().entities.get('HOLE')).toMatchObject({ center: { x: 80, y: 30 } });
    expect(cadIsDirty()).toBe(false);
  });

  it('Contract #10 (F-POLYLINE-JOIN-EXPLODE): joins LINE + ARC slot into closed bulged POLYLINE, picks/crosses bulge accurately, PEDITs Open/Close, and explodes losslessly', () => {
    // Stadium slot: bottom line (20,10)-(60,10), right semicircle center(60,20) r=10 [-pi/2 -> pi/2],
    // top line (60,30)-(20,30), left semicircle center(20,20) r=10 [pi/2 -> 3pi/2]
    const bot = makeLine('BOT', 20, 10, 60, 10);
    const rightArc = makeArc('RARC', 60, 20, 10, -Math.PI / 2, Math.PI / 2);
    const top = makeLine('TOP', 60, 30, 20, 30);
    const leftArc = makeArc('LARC', 20, 20, 10, Math.PI / 2, 1.5 * Math.PI);
    mountWith([bot, rightArc, top, leftArc]);

    // Pre-select all 4 segments and run JOIN (J)
    act(() => store().setSelection(['BOT', 'RARC', 'TOP', 'LARC']));
    submitCmd('J');

    expect(store().undoStack).toHaveLength(1);
    const allAfterJoin = store().getEntitiesArray();
    expect(allAfterJoin).toHaveLength(1);
    const joined = allAfterJoin[0] as PolylineEntity;
    expect(joined.type).toBe('POLYLINE');
    expect(joined.closed).toBe(true);
    expect(joined.vertices.filter(v => v.bulge && Math.abs(v.bulge) > 0.99)).toHaveLength(2);

    // Bulged POLYLINE renders via Konva Shape sceneFunc invoking ctx.arc(...)
    expect(screen.getByTestId(joined.id).getAttribute('data-arcs')).toBeTruthy();

    // Pointer selection accurately picks & crosses the right semicircular bulge apex at (70, 20)!
    expect(pickEntity([joined], { x: 70, y: 20 }, 1)).toBe(joined.id);
    expect(pickEntity([joined], { x: 40, y: 20 }, 1)).toBeNull();
    expect(regionEntities([joined], { x: 72, y: 22 }, { x: 68, y: 18 })).toEqual([joined.id]);

    // EXPLODE (X) losslessly decomposes back into 2 LINEs + 2 ARCs in 1 atomic Undo transaction
    act(() => store().setSelection([joined.id]));
    submitCmd('X');
    const exploded = store().getEntitiesArray();
    expect(exploded).toHaveLength(4);
    expect(exploded.filter(e => e.type === 'LINE')).toHaveLength(2);
    expect(exploded.filter(e => e.type === 'ARC')).toHaveLength(2);

    // Undo restores the closed bulged POLYLINE
    submitCmd('UNDO');
    expect(store().getEntitiesArray()).toHaveLength(1);
    expect((store().getEntitiesArray()[0] as PolylineEntity).closed).toBe(true);

    // PEDIT OPEN & CLOSE toggle closed in 1 Undo step each
    act(() => store().setSelection([joined.id]));
    submitCmd('PEDIT OPEN');
    expect((store().entities.get(joined.id) as PolylineEntity).closed).toBe(false);
    submitCmd('PEDIT CLOSE');
    expect((store().entities.get(joined.id) as PolylineEntity).closed).toBe(true);
  });

  it('Contract #11 (F-BREAK-LENGTHEN-CURVES): executes BREAKATPOINT, 2-point CIRCLE BREAK, LENGTHEN Delta, polyline OFFSET, and Shift Trim<->Extend', () => {
    const lBreak = makeLine('LB', 0, 0, 100, 0);
    const circ = makeCircle('CIR', 160, 40, 20);
    const lLen = makeLine('LL', 0, 50, 40, 50);
    const box = makePoly(
      'BOX',
      [
        { x: 0, y: 100 },
        { x: 50, y: 100 },
        { x: 50, y: 140 },
        { x: 0, y: 140 },
      ],
      true,
    );
    const lShort = makeLine('LS', 10, 200, 40, 200);
    const bWall = makeLine('BW', 80, 180, 80, 220);
    mountWith([lBreak, circ, lLen, box, lShort, bWall]);

    // 1. BREAKATPOINT on LB at (35, 0) -> 2 contiguous lines with 0 mm gap
    act(() => store().setSelection(['LB']));
    submitCmd('BREAKATPOINT');
    submitCmd('35,0');
    const lb1 = store().entities.get('LB') as LineEntity;
    const lb2 = store()
      .getEntitiesArray()
      .find(e => e.type === 'LINE' && e.id !== 'LB' && e.start.x === 35 && e.start.y === 0) as LineEntity;
    expect(lb1.end).toEqual({ x: 35, y: 0 });
    expect(lb2.end).toEqual({ x: 100, y: 0 });

    // 2. BREAK (2-point) on CIRCLE -> converts to CCW ARC
    act(() => store().setSelection(['CIR']));
    submitCmd('BR');
    submitCmd('180,40'); // 0 deg
    submitCmd('160,60'); // 90 deg
    const brokenCirc = store().entities.get('CIR') as ArcEntity;
    expect(brokenCirc.type).toBe('ARC');
    expect(brokenCirc.startAngle).toBeCloseTo(Math.PI / 2, 6);
    expect(brokenCirc.endAngle).toBeCloseTo(0, 6);

    // 3. LENGTHEN Delta +18 mm near right end of LL -> length 40 -> 58 mm
    act(() => store().setSelection(['LL']));
    submitCmd('LEN');
    fireEvent.change(screen.getByRole('textbox', { name: 'Lengthen value' }), { target: { value: '18' } });
    clickWorld(38, 50);
    expect(store().entities.get('LL')).toMatchObject({ start: { x: 0, y: 50 }, end: { x: 58, y: 50 } });
    fireEvent.keyDown(cmdInput(), { key: 'Escape' });

    // 4. Full-curve OFFSET on closed POLYLINE BOX outward by 6 mm
    submitCmd('O');
    fireEvent.change(screen.getByRole('textbox', { name: 'Offset distance (mm)' }), { target: { value: '6' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Modify target' }), { target: { value: 'BOX' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Modify pick (mm)' }), { target: { value: '-10,120' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận Modify' }));
    const offsetPoly = store()
      .getEntitiesArray()
      .find(e => e.type === 'POLYLINE' && e.id !== 'BOX') as PolylineEntity;
    expect(offsetPoly).toBeDefined();
    expect(offsetPoly.closed).toBe(true);
    expect(Math.min(...offsetPoly.vertices.map(v => v.x))).toBeCloseTo(-6, 5);
    expect(Math.max(...offsetPoly.vertices.map(v => v.x))).toBeCloseTo(56, 5);
    fireEvent.keyDown(cmdInput(), { key: 'Escape' });

    // 5. TRIM Quick Mode + Shift-click on canvas inverts TRIM -> EXTEND on LS up to BW!
    submitCmd('TR');
    clickWorld(38, 200, true);
    expect(screen.getByRole('button', { name: 'Xác nhận Modify' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận Modify' }));
    expect(store().entities.get('LS')).toMatchObject({ start: { x: 10, y: 200 }, end: { x: 80, y: 200 } });
  });

  it('Contract #12 (F-INQUIRY-MEASURE): computes hole-aware Net Area & 2-point DIST while remaining 100% read-only (CLEAN & Redo preserved)', () => {
    const plate = makePoly(
      'PLATE',
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 60 },
        { x: 0, y: 60 },
      ],
      true,
    );
    const hole = makeCircle('HOLE1', 30, 30, 10);
    mountWith([plate, hole]);

    // Seed Undo/Redo stack so we verify Redo stack reference is strictly untouched
    submitCmd('CIRCLE');
    submitCmd('200,200');
    submitCmd('5');
    submitCmd('UNDO');
    expect(cadIsDirty()).toBe(false);
    const entitiesBefore = store().entities;
    const undoBefore = store().undoStack;
    const redoBefore = store().redoStack;
    expect(redoBefore).toHaveLength(1);

    // AREA (AA): click interior point (10, 10) -> Gross 6000, 1 hole subtracted (π*100), Net ≈ 5685.84 mm², Cut Perimeter ≈ 382.83 mm
    submitCmd('AA');
    const inquiryRegion = screen.getByRole('region', { name: 'Inquiry Readout' });
    expect(inquiryRegion).toBeInTheDocument();
    clickWorld(10, 10);
    expect(within(inquiryRegion).getByText('5685.84 mm²')).toBeInTheDocument();
    expect(within(inquiryRegion).getByText('6000.00 mm²')).toBeInTheDocument();
    expect(within(inquiryRegion).getByText('382.83 mm')).toBeInTheDocument();

    // DIST (DI): 2-point measurement (0,0) -> (30,40) = 50.000 mm, ∠53.13°
    submitCmd('DI');
    submitCmd('0,0');
    submitCmd('30,40');
    expect(within(inquiryRegion).getByText('50.000 mm')).toBeInTheDocument();
    expect(within(inquiryRegion).getByText(/∠53\.13°/)).toBeInTheDocument();
    expect(screen.getByTestId('inquiry-dist-result')).toHaveAttribute('data-stroke', '#f59e0b');

    // Quick measure live hover renders dashed #f59e0b clearance callouts
    fireEvent.click(within(inquiryRegion).getByRole('button', { name: 'Quick' }));
    moveWorld(70, 30);
    expect(screen.getByTestId('inquiry-quick-h')).toHaveAttribute('data-stroke', '#f59e0b');
    expect(screen.getByTestId('inquiry-quick-v')).toHaveAttribute('data-stroke', '#f59e0b');

    // Escape closes Inquiry cleanly
    fireEvent.keyDown(cmdInput(), { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Inquiry Readout' })).not.toBeInTheDocument();

    // Strictly READ-ONLY invariant
    expect(store().entities).toBe(entitiesBefore);
    expect(store().undoStack).toBe(undoBefore);
    expect(store().redoStack).toBe(redoBefore);
    expect(cadIsDirty()).toBe(false);
  });

  it('Contract #13 (F-CNC-OVERKILL-CLEANUP): stages magenta Preview without mutation, commits atomic Apply preserving locked entities, and supports Undo/Redo', () => {
    const lBase = makeLine('L_BASE', 0, 0, 50, 0);
    const lDup = makeLine('L_DUP', 50, 0, 0, 0); // reversed duplicate
    const lOverlap = makeLine('L_OVER', 30, 0, 90, 0); // collinear overlap -> merges to 0..90
    const lMicro = makeLine('L_MICRO', 5, 5, 5.002, 5); // micro-entity <= 0.01 mm
    const lLocked = makeLine('L_LOCK', 0, 0, 50, 0, { locked: true }); // MUST stay untouched
    mountWith([lBase, lDup, lOverlap, lMicro, lLocked]);

    const originalMap = store().entities;
    fireEvent.click(screen.getByRole('button', { name: 'Overkill' }));
    const dialog = screen.getByRole('dialog', { name: 'CNC Overkill Cleanup' });
    expect(dialog).toBeInTheDocument();

    // Preview highlights redundant entities in magenta (#ff2bd6) without mutating document/history
    fireEvent.click(within(dialog).getByRole('button', { name: 'Quét kiểm tra (Preview)' }));
    expect(within(dialog).getByText(/Trước → Sau: 5 → 2/)).toBeInTheDocument();
    expect(screen.getByTestId('L_DUP')).toHaveAttribute('data-stroke', '#ff2bd6');
    expect(screen.getByTestId('L_MICRO')).toHaveAttribute('data-stroke', '#ff2bd6');
    expect(screen.getByTestId('L_LOCK')).not.toHaveAttribute('data-stroke', '#ff2bd6');
    expect(store().entities).toBe(originalMap);
    expect(store().undoStack).toHaveLength(0);
    expect(cadIsDirty()).toBe(false);

    // Apply commits 1 atomic Undo transaction, clears highlight, and closes dialog
    fireEvent.click(within(dialog).getByRole('button', { name: 'Làm sạch (Apply)' }));
    expect(screen.queryByRole('dialog', { name: 'CNC Overkill Cleanup' })).not.toBeInTheDocument();
    expect(store().undoStack).toHaveLength(1);
    expect(cadIsDirty()).toBe(true);
    expect(store().entities.size).toBe(2);
    expect(store().entities.get('L_BASE')).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 90, y: 0 } });
    expect(store().entities.get('L_LOCK')).toBe(lLocked);
    expect(session().getSnapshot().overkillHighlightIds).toEqual([]);

    // Undo restores all 5 original entities; Redo reapplies cleanup cleanly
    submitCmd('UNDO');
    expect(store().entities.size).toBe(5);
    expect(cadIsDirty()).toBe(false);
    submitCmd('REDO');
    expect(store().entities.size).toBe(2);
    expect(store().entities.get('L_BASE')).toMatchObject({ end: { x: 90, y: 0 } });
  });
});
