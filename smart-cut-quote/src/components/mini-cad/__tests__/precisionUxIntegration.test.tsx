import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import type { CADEntity } from '../../../lib/dxf-editor/types';
import { getCadWorkspace, resetCadDrawing, cadIsDirty } from '../workspaceSession';
import { bindCadAuxDocument, createDefaultCadAuxDocument, getCadAuxDocument } from '../cadEntities';
import { createLayer, getLayerDocument } from '../layerDocument';
import MiniCad from '../../../pages/MiniCad';

vi.stubGlobal('crypto', webcrypto);

// Mock Konva primitives only; preserve full production stage handlers, session, store, and overlays.
vi.mock('react-konva', () => {
  const Shape = (props: any) => (
    <span
      data-testid={props.id || undefined}
      data-fill={props.fill}
      data-stroke={props.stroke}
      data-points={props.points ? JSON.stringify(props.points) : undefined}
      data-x={props.x}
      data-y={props.y}
    >
      {props.children}
    </span>
  );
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
    Layer: Shape,
    Line: Shape,
    Circle: Shape,
    Rect: Shape,
    Group: Shape,
    RegularPolygon: Shape,
  };
});

const store = () => useEditorStore.getState();
const session = () => getCadWorkspace().controller;
const cmdInput = () => screen.getByRole('textbox', { name: 'CAD command' });

function mount() {
  render(
    <MemoryRouter>
      <MiniCad />
    </MemoryRouter>,
  );
  act(() => {
    store().setCamera({ x: 0, y: 0, zoom: 1 });
  });
}

function typeCmd(text: string) {
  fireEvent.change(cmdInput(), { target: { value: text } });
}

function submitCmd(text: string) {
  typeCmd(text);
  fireEvent.submit(cmdInput().closest('form')!);
}

function worldToClient(x: number, y: number) {
  const cam = store().camera;
  return { clientX: (x - cam.x) * cam.zoom, clientY: 480 - (y - cam.y) * cam.zoom };
}

function moveWorld(x: number, y: number, extra: Record<string, unknown> = {}) {
  fireEvent.mouseMove(screen.getByTestId('stage'), { ...worldToClient(x, y), ...extra });
}

function clickWorld(x: number, y: number, shiftKey = false) {
  const pt = worldToClient(x, y);
  fireEvent.mouseDown(screen.getByTestId('stage'), { button: 0, ...pt, shiftKey });
  fireEvent.mouseUp(screen.getByTestId('stage'), { button: 0, ...pt, shiftKey });
}

const makeLine = (
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  extra: Partial<CADEntity & { lineType?: string; lineWeight?: string }> = {},
): CADEntity =>
  ({
    id,
    type: 'LINE',
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    layer: '0',
    color: '#a4e7c2',
    visible: true,
    locked: false,
    ...extra,
  }) as CADEntity;

const makeCircle = (id: string, cx: number, cy: number, radius: number, extra: Partial<CADEntity> = {}): CADEntity =>
  ({
    id,
    type: 'CIRCLE',
    center: { x: cx, y: cy },
    radius,
    layer: '0',
    color: '#a4e7c2',
    visible: true,
    locked: false,
    ...extra,
  }) as CADEntity;

beforeEach(() => {
  store().reset();
  resetCadDrawing();
  const s = session();
  const snap = s.getSnapshot();
  if (snap.precision.direction !== 'none') s.toggleDirection(snap.precision.direction);
  s.setGridSnap(false);
  s.setSnapModes(['endpoint', 'midpoint']);
  s.setOtrackEnabled(false);
  s.setDynHudEnabled(true);
});

afterEach(cleanup);

describe('CAD-PRECISION-UX-B01 Integration Contracts', () => {
  it('F-OSNAP-EXTENDED: wires 8-mode Drafting Settings dialog (OS alias), Select All/Clear All, and live INT/QUA/PER/TAN/NEA snaps without history mutation', () => {
    mount();
    const hLine = makeLine('h', 0, 20, 100, 20);
    const vLine = makeLine('v', 35, 0, 35, 60);
    const circle = makeCircle('c', 150, 50, 20);
    act(() => {
      store().setEntities([hLine, vLine, circle]);
    });

    // Open Snap Settings via OS alias (non-dirty)
    submitCmd('OS');
    const dialog = screen.getByRole('dialog', { name: 'Object snap settings' });
    expect(dialog).toBeInTheDocument();

    // Select All enables all 8 modes; Apply commits extended settings without dirty/history
    fireEvent.click(within(dialog).getByRole('button', { name: 'Select All' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(session().getSnapshot().snapModes).toHaveLength(8);
    expect(store().undoStack).toHaveLength(0);

    // Intersection (INT) snap between hLine & vLine at (35, 20)
    submitCmd('L');
    moveWorld(37, 21);
    expect(screen.getByRole('note')).toHaveTextContent(/intersection · 35\.000, 20\.000/);

    // Quadrant (QUA) snap on circle right quadrant (170, 50)
    moveWorld(171, 50);
    expect(screen.getByRole('note')).toHaveTextContent(/quadrant · 170\.000, 50\.000/);

    // Perpendicular (PER) from base (30, 50) onto horizontal line y=20 -> foot (30, 20)
    submitCmd('30,50');
    act(() => session().setSnapOverride('perpendicular'));
    moveWorld(31, 21);
    expect(screen.getByRole('note')).toHaveTextContent(/perpendicular · 30\.000, 20\.000/);

    // Tangent (TAN) from exterior base (150, 90) onto circle (150, 50, r=20)
    submitCmd('C');
    submitCmd('L');
    submitCmd('150,90');
    act(() => session().setSnapOverride('tangent'));
    // d = 40, r = 20 -> touchpoints at (150 ± 10√3, 60) ≈ (167.32, 60)
    moveWorld(167.3, 60);
    expect(screen.getByRole('note')).toHaveTextContent(/tangent/);

    // Nearest (NEA) works far from exact points without masking exact Endpoint
    act(() => {
      session().setSnapOverride(null);
      session().setSnapModes(['endpoint', 'nearest']);
    });
    moveWorld(2, 20);
    expect(screen.getByRole('note')).toHaveTextContent(/endpoint · 0\.000, 20\.000/);
    moveWorld(25, 22);
    expect(screen.getByRole('note')).toHaveTextContent(/nearest · 25\.000, 20\.000/);
  });

  it('F-OTRACK-POLAR: supports F11 OTRACK + acquisition, virtual Tracking Intersection, configurable Polar angles (30°), and F8/F10 mutual exclusion', () => {
    mount();
    const l1 = makeLine('l1', 10, 20, 40, 20);
    const l2 = makeLine('l2', 60, 80, 90, 80);
    act(() => {
      store().setEntities([l1, l2]);
    });

    // F11 toggles OTRACK on
    fireEvent.keyDown(cmdInput(), { key: 'F11' });
    expect(screen.getByRole('button', { name: 'OTRACK' })).toHaveAttribute('aria-pressed', 'true');

    submitCmd('L');
    // Acquire two OTRACK points via Alt+Hover over endpoints (10,20) and (60,80)
    moveWorld(10, 20, { altKey: true });
    moveWorld(60, 80, { altKey: true });
    expect(session().getSnapshot().otrackPoints).toEqual([
      { x: 10, y: 20 },
      { x: 60, y: 80 },
    ]);
    expect(screen.getByTestId('otrack-point-0')).toBeInTheDocument();
    expect(screen.getByTestId('otrack-point-1')).toBeInTheDocument();

    // Hover near virtual orthogonal intersection (60, 20) -> Tracking Intersection tooltip + 2 dashed cyan rays
    moveWorld(63, 22);
    expect(screen.getByRole('note')).toHaveTextContent('Tracking Intersection: 60, 20');
    expect(screen.getByTestId('tracking-ray-0')).toHaveAttribute('data-stroke', '#38bdf8');
    expect(screen.getByTestId('tracking-ray-1')).toHaveAttribute('data-stroke', '#38bdf8');

    // Click commits start point at exact (60, 20) and clears OTRACK + points
    clickWorld(63, 22);
    expect(session().getSnapshot().points).toEqual([{ x: 60, y: 20 }]);
    expect(session().getSnapshot().otrackPoints).toEqual([]);

    // Configure Polar increment to 30° and verify mutual exclusion with Ortho (F8)
    fireEvent.keyDown(cmdInput(), { key: 'F8' });
    expect(screen.getByRole('button', { name: 'Ortho' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByRole('combobox', { name: 'Polar increment angle' }), { target: { value: '30' } });
    fireEvent.keyDown(cmdInput(), { key: 'F10' });
    expect(screen.getByRole('button', { name: 'Polar 30°' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Ortho' })).toHaveAttribute('aria-pressed', 'false');

    // Move at ~31° from base (60, 20): captures exact 30° Polar ray
    const rad31 = (31 * Math.PI) / 180;
    moveWorld(60 + 50 * Math.cos(rad31), 20 + 50 * Math.sin(rad31));
    expect(screen.getByRole('note')).toHaveTextContent(/Polar: .+ < 30°/);
    expect(screen.getByTestId('tracking-ray-0')).toHaveAttribute('data-stroke', '#38bdf8');

    // Enabling Ortho (F8) turns Polar (F10) off
    fireEvent.keyDown(cmdInput(), { key: 'F8' });
    expect(screen.getByRole('button', { name: 'Ortho' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Polar 30°' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('F-DIRECT-DISTANCE-REPEAT: handles <angle ray lock + DDE, invalid DDE Redo preservation, and Spacebar submit/finish/repeat', () => {
    mount();
    // Seed Undo/Redo history first so we verify Redo preservation on rejected DDE
    submitCmd('CIRCLE');
    submitCmd('10,10');
    submitCmd('5');
    submitCmd('UNDO');
    const savedRedo = store().redoStack;
    expect(savedRedo).toHaveLength(1);

    // Start LINE at (0, 0), lock angle <30 via Spacebar submit, then DDE 55 via Spacebar
    submitCmd('L');
    submitCmd('0,0');
    typeCmd('<30');
    fireEvent.keyDown(cmdInput(), { key: ' ' });
    expect(session().getSnapshot().angleLockDeg).toBe(30);
    expect(cmdInput()).toHaveValue('');
    expect(screen.getByTestId('angle-lock-ray')).toHaveAttribute('data-stroke', '#00e5ff');

    // Rejected invalid DDE (-5, 0) keeps angleLockDeg, basePoint, clean dirty, and Redo intact
    for (const bad of ['0', '-5', '1e-7', '1000001']) {
      submitCmd(bad);
      expect(screen.getByRole('status')).toHaveTextContent(/Khoảng cách trực tiếp/);
      expect(store().entities.size).toBe(0);
      expect(store().redoStack).toBe(savedRedo);
      expect(cadIsDirty()).toBe(false);
    }

    // Valid DDE 55 along <30 ray via Spacebar
    typeCmd('55');
    expect(screen.getByLabelText('Point preview')).toBeInTheDocument();
    fireEvent.keyDown(cmdInput(), { key: ' ' });
    expect(session().getSnapshot().angleLockDeg).toBeNull();
    const lines = store().getEntitiesArray();
    expect(lines).toHaveLength(1);
    expect(lines[0].type).toBe('LINE');
    if (lines[0].type === 'LINE') {
      expect(lines[0].end.x).toBeCloseTo(55 * Math.cos(Math.PI / 6), 6);
      expect(lines[0].end.y).toBeCloseTo(55 * Math.sin(Math.PI / 6), 6);
    }

    // DDE along constrained cursor vector (Ortho ON, move cursor +Y, enter 20)
    fireEvent.keyDown(cmdInput(), { key: 'F8' });
    moveWorld(lines[0].type === 'LINE' ? lines[0].end.x + 2 : 0, lines[0].type === 'LINE' ? lines[0].end.y + 40 : 40);
    typeCmd('20');
    fireEvent.keyDown(cmdInput(), { key: ' ' });
    const secondLine = store().getEntitiesArray()[1];
    expect(secondLine.type).toBe('LINE');
    if (lines[0].type === 'LINE' && secondLine.type === 'LINE') {
      expect(secondLine.end.x).toBeCloseTo(lines[0].end.x, 6);
      expect(secondLine.end.y).toBeCloseTo(lines[0].end.y + 20, 6);
    }

    // Empty Spacebar finishes active LINE (chain.length >= 1)
    fireEvent.keyDown(cmdInput(), { key: ' ' });
    expect(session().getSnapshot().tool).toBe('select');
    expect(session().getSnapshot().lastRepeatableCommand).toBe('line');

    // Empty Spacebar while idle in SELECT repeats last repeatable command (LINE)
    fireEvent.keyDown(cmdInput(), { key: ' ' });
    expect(session().getSnapshot().tool).toBe('line');
  });

  it('F-GRIPS-DIRECT: renders cold grips, blocks locked/xref grips, stretches via hot grip + DDE/click with 1 Undo and Escape cancel', () => {
    mount();
    const editableLine = makeLine('L1', 10, 20, 60, 20, {
      color: '#ff0000',
      lineType: 'Dashed',
      lineWeight: '0.50',
    });
    const lockedLine = makeLine('L_LOCK', 10, 60, 60, 60, { locked: true });
    const xrefLine = makeLine('L_XREF', 10, 80, 60, 80, { layer: 'REF|BASE' });
    const editableCircle = makeCircle('C1', 150, 100, 18);

    act(() => {
      store().setEntities([editableLine, lockedLine, xrefLine, editableCircle]);
      store().setSelection(['L1', 'L_LOCK', 'L_XREF', 'C1']);
    });

    // Editable LINE (3 grips) + CIRCLE (5 grips) render blue cold grips; locked & xref render ZERO grips
    expect(screen.getByTestId('L1:end')).toHaveAttribute('data-fill', '#2563eb');
    expect(screen.getByTestId('C1:quadrant:0')).toHaveAttribute('data-fill', '#2563eb');
    expect(screen.queryByTestId('L_LOCK:start')).not.toBeInTheDocument();
    expect(screen.queryByTestId('L_XREF:start')).not.toBeInTheDocument();

    // Click right quadrant grip of CIRCLE at (168, 100) -> promotes to red Hot Grip and focuses command input
    clickWorld(168, 100);
    expect(session().getSnapshot().hotGrip?.grip.id).toBe('C1:quadrant:0');
    expect(screen.getByTestId('hot-C1:quadrant:0')).toHaveAttribute('data-fill', '#ef4444');
    expect(document.activeElement).toBe(cmdInput());

    // Move pointer to (178, 100) -> live preview entity & Dynamic HUD appear; Escape cancels without history
    moveWorld(178, 100);
    expect(screen.getByTestId('grip-preview-C1')).toBeInTheDocument();
    expect(screen.getByTestId('cad-dynamic-hud')).toBeInTheDocument();
    fireEvent.keyDown(cmdInput(), { key: 'Escape' });
    expect(session().getSnapshot().hotGrip).toBeNull();
    expect(store().undoStack).toHaveLength(0);
    expect(store().entities.get('C1')).toMatchObject({ radius: 18 });

    // Stretch L1 end grip (60, 20) via <0 + DDE 40 -> end becomes (100, 20) in 1 Undo preserving style metadata
    clickWorld(60, 20);
    expect(session().getSnapshot().hotGrip?.grip.id).toBe('L1:end');
    submitCmd('<0');
    submitCmd('40');
    expect(session().getSnapshot().hotGrip).toBeNull();
    expect(store().undoStack).toHaveLength(1);
    expect(store().entities.get('L1')).toMatchObject({
      id: 'L1',
      color: '#ff0000',
      lineType: 'Dashed',
      lineWeight: '0.50',
      start: { x: 10, y: 20 },
      end: { x: 100, y: 20 },
    });

    // Undo restores exact pre-grip geometry; Redo reapplies it
    fireEvent.keyDown(cmdInput(), { key: 'z', ctrlKey: true });
    expect(store().entities.get('L1')).toMatchObject({ end: { x: 60, y: 20 } });
    fireEvent.keyDown(cmdInput(), { key: 'y', ctrlKey: true });
    expect(store().entities.get('L1')).toMatchObject({ end: { x: 100, y: 20 } });

    // No-op grip commit (clicking exact origin) pushes 0 history
    const undoCountBefore = store().undoStack.length;
    clickWorld(100, 20);
    expect(session().getSnapshot().hotGrip?.grip.id).toBe('L1:end');
    clickWorld(100, 20);
    expect(session().getSnapshot().hotGrip).toBeNull();
    expect(store().undoStack).toHaveLength(undoCountBefore);
  });

  it('F-DYNAMIC-HUD-ALIASES: toggles F12 Dynamic HUD and executes E, CP, MA, LAYISO/LAYUNISO, LAYOFF/LAYON, PR, OS, Z aliases', () => {
    mount();
    let map = new Map<string, CADEntity>([
      ['L0', makeLine('L0', 0, 0, 40, 0)],
    ]);
    map = createLayer(map, 'CUT', { color: '#00ff00' });
    const cutId = [...getLayerDocument(map).layers.values()].find(l => l.name === 'CUT')!.id;
    map.set('LCUT', makeLine('LCUT', 0, 30, 40, 30, { layer: cutId }));
    act(() => {
      useEditorStore.setState({ entities: map });
    });

    // F12 Dynamic HUD active during LINE and hides cleanly when toggled OFF
    submitCmd('L');
    submitCmd('0,0');
    moveWorld(30, 40);
    expect(screen.getByTestId('cad-dynamic-hud')).toBeInTheDocument();
    expect(screen.getByTestId('cad-dynamic-hud-readout')).toHaveTextContent('L: 50 mm · ∠53.13°');
    typeCmd('55');
    expect(screen.getByTestId('cad-dynamic-hud-readout')).toHaveTextContent('L: 55 mm · ∠53.13°');
    expect(screen.getByTestId('cad-dynamic-hud-input')).toHaveTextContent('55');
    fireEvent.keyDown(cmdInput(), { key: 'F12' });
    expect(screen.getByRole('button', { name: 'DYN' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('cad-dynamic-hud')).not.toBeInTheDocument();
    fireEvent.keyDown(cmdInput(), { key: 'F12' });
    expect(screen.getByRole('button', { name: 'DYN' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(cmdInput(), { key: 'Escape' });
    fireEvent.keyDown(cmdInput(), { key: 'Escape' });

    // CP activates COPY when selection is eligible
    act(() => store().setSelection(['L0']));
    submitCmd('CP');
    expect(session().getSnapshot().tool).toBe('copy');
    fireEvent.keyDown(cmdInput(), { key: 'Escape' });

    // MA opens Match Properties
    submitCmd('MA');
    expect(session().getSnapshot().advanced.open).toBe(true);
    expect(session().getSnapshot().advanced.mode).toBe('match');
    fireEvent.keyDown(cmdInput(), { key: 'Escape' });

    // LAYISO & LAYUNISO manipulate view mask only (zero undo entries)
    act(() => store().setSelection(['LCUT']));
    const undoBeforeIso = store().undoStack.length;
    submitCmd('LAYISO');
    expect(session().getSnapshot().advanced.mask?.has(cutId)).toBe(true);
    expect(store().undoStack).toHaveLength(undoBeforeIso);
    submitCmd('LAYUNISO');
    expect(session().getSnapshot().advanced.mask).toBeNull();
    expect(store().undoStack).toHaveLength(undoBeforeIso);

    // LAYOFF refuses current layer ('0') without history, succeeds on non-current layer ('CUT') in 1 Undo, LAYON restores in 1 Undo
    act(() => store().setSelection(['L0']));
    submitCmd('LAYOFF');
    expect(screen.getByRole('status')).toHaveTextContent(/Không thể tắt layer hiện hành/);
    expect(store().undoStack).toHaveLength(undoBeforeIso);

    act(() => store().setSelection(['LCUT']));
    submitCmd('LAYOFF');
    expect(getLayerDocument(store().entities).layers.get(cutId)?.on).toBe(false);
    expect(store().undoStack).toHaveLength(undoBeforeIso + 1);

    submitCmd('LAYON');
    expect(getLayerDocument(store().entities).layers.get(cutId)?.on).toBe(true);
    expect(store().undoStack).toHaveLength(undoBeforeIso + 2);

    // PR reveals Properties inspector if hidden (non-dirty/no history)
    fireEvent.click(screen.getByRole('button', { name: 'Toggle Properties' }));
    expect(screen.queryByLabelText('Properties and Layers')).not.toBeInTheDocument();
    const undoBeforeView = store().undoStack.length;
    submitCmd('PR');
    expect(screen.getByLabelText('Properties and Layers')).toBeInTheDocument();
    expect(store().undoStack).toHaveLength(undoBeforeView);

    // Z zooms to extents without touching history
    const camBefore = store().camera;
    submitCmd('Z');
    expect(store().camera).not.toEqual(camBefore);
    expect(store().undoStack).toHaveLength(undoBeforeView);

    // E erases selected unlocked entity in 1 Undo entry
    act(() => store().setSelection(['L0']));
    submitCmd('E');
    expect(store().entities.has('L0')).toBe(false);
    expect(store().undoStack).toHaveLength(undoBeforeView + 1);
    submitCmd('UNDO');
    expect(store().entities.has('L0')).toBe(true);
  });

  it('F-PRECISION-UX-LIFECYCLE: enforces transient-first Escape/Undo order, #x,y precedence, Redo preservation, and CadAuxDocument inheritance', () => {
    mount();
    // Attach custom CadAuxDocument to initial map and verify inheritance across commit/Undo/Redo
    const customAux = {
      ...createDefaultCadAuxDocument(),
      units: { unit: 'inch' as const, precision: 3 as const, mirrtext: 1 as const },
      revision: 42,
    };
    bindCadAuxDocument(store().entities, customAux);

    // Explicit #x,y overrides Ortho and Grid Snap
    fireEvent.keyDown(cmdInput(), { key: 'F8' });
    fireEvent.keyDown(cmdInput(), { key: 'F9' });
    submitCmd('LINE');
    submitCmd('#13,27');
    submitCmd('#45,61');
    submitCmd('');
    const created = store().getEntitiesArray()[0];
    expect(created).toMatchObject({ type: 'LINE', start: { x: 13, y: 27 }, end: { x: 45, y: 61 } });
    expect(getCadAuxDocument(store().entities)).toBe(customAux);

    // Undo and Redo preserve CadAuxDocument identity
    submitCmd('UNDO');
    expect(store().entities.size).toBe(0);
    expect(getCadAuxDocument(store().entities)).toBe(customAux);
    expect(cadIsDirty()).toBe(false);

    const redo = store().redoStack;
    // View/settings toggles NEVER flip dirty or clear Redo
    for (const k of ['F3', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12']) {
      fireEvent.keyDown(cmdInput(), { key: k });
    }
    fireEvent.change(screen.getByRole('combobox', { name: 'Polar increment angle' }), { target: { value: '45' } });
    submitCmd('Z');
    submitCmd('PR');
    submitCmd('OS');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(cadIsDirty()).toBe(false);
    expect(store().redoStack).toBe(redo);

    // Redo restores entity and CadAuxDocument
    submitCmd('REDO');
    expect(store().entities.size).toBe(1);
    expect(getCadAuxDocument(store().entities)).toBe(customAux);

    // Transient-first Escape peel order: SnapSettings -> angleLock -> active tool -> selection
    act(() => store().setSelection([created.id]));
    submitCmd('L');
    submitCmd('0,0');
    submitCmd('<45');
    submitCmd('OS');
    expect(screen.getByRole('dialog', { name: 'Object snap settings' })).toBeInTheDocument();

    // 1. Escape closes SnapSettings modal first
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(session().getSnapshot().angleLockDeg).toBe(45);
    expect(session().getSnapshot().tool).toBe('line');

    // 2. Escape clears angleLockDeg next while staying in LINE
    fireEvent.keyDown(cmdInput(), { key: 'Escape' });
    expect(session().getSnapshot().angleLockDeg).toBeNull();
    expect(session().getSnapshot().tool).toBe('line');

    // 3. Escape cancels LINE back to SELECT while preserving selection
    fireEvent.keyDown(cmdInput(), { key: 'Escape' });
    expect(session().getSnapshot().tool).toBe('select');
    expect(store().selectedIds.has(created.id)).toBe(true);

    // 4. Escape clears selection last
    fireEvent.keyDown(cmdInput(), { key: 'Escape' });
    expect(store().selectedIds.size).toBe(0);
  });
});
