import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import type { CADEntity } from '../../../lib/dxf-editor/types';
import { createMiniCadSession } from '../session';
import { MiniCadCanvas } from '../MiniCadCanvas';
import { getCadWorkspace, resetCadDrawing } from '../workspaceSession';
import MiniCad from '../../../pages/MiniCad';
import { regionEntities } from '../pointerSelection';

// No jsdom canvas: replace native rendering only, keep production stage handlers/session/store.
vi.mock('react-konva', () => {
  const Shape = ({ id, children }: any) => <span id={id}>{children}</span>;
  return {
    Stage: ({ children, onMouseDown, onMouseMove, onMouseUp }: any) => {
      const event = (e: any) => ({ evt: e.nativeEvent, target: { id: () => e.target.id, getStage: () => ({ getPointerPosition: () => ({ x: e.clientX, y: e.clientY }) }) } });
      return <div data-testid="stage" onMouseDown={e => onMouseDown(event(e))} onMouseMove={e => onMouseMove(event(e))} onMouseUp={e => onMouseUp(event(e))}>{children}</div>;
    }, Layer: Shape, Line: Shape, Circle: Shape, Rect: Shape, Group: Shape, RegularPolygon: Shape,
  };
});

const store = () => useEditorStore.getState();
const line = (id: string, x1: number, y1: number, x2: number, y2: number, extra = {}): CADEntity => ({ id, type: 'LINE', start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, layer: '0', color: '#fff', visible: true, locked: false, ...extra });
const path: CADEntity = { id: 'path', type: 'POLYLINE', vertices: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }, { x: 0, y: 40 }], closed: true, layer: '0', color: '#fff', visible: true, locked: false };
const circle: CADEntity = { id: 'circle', type: 'CIRCLE', center: { x: 100, y: 100 }, radius: 20, layer: '0', color: '#fff', visible: true, locked: false };
function mount(entities: CADEntity[]) {
  const session = createMiniCadSession();
  store().setEntities(entities); store().setCamera({ x: 0, y: 0, zoom: 1 });
  render(<MiniCadCanvas session={session} onCursor={() => {}} onSize={() => {}} />);
  return session;
}
function mouse(kind: 'down' | 'move' | 'up', x: number, y: number, shiftKey = false, id?: string) {
  const target = id ? document.getElementById(id)! : screen.getByTestId('stage');
  fireEvent[kind === 'down' ? 'mouseDown' : kind === 'move' ? 'mouseMove' : 'mouseUp'](target, { button: 0, clientX: x, clientY: 480 - y, shiftKey });
}
function pick(x: number, y: number, shift = false, id?: string) { mouse('down', x, y, shift, id); mouse('up', x, y, shift, id); }
function box(x1: number, y1: number, x2: number, y2: number, shift = false) { mouse('down', x1, y1, shift); mouse('move', x2, y2, shift); mouse('up', x2, y2, shift); }
beforeEach(() => { store().reset(); resetCadDrawing(); getCadWorkspace().controller.setSnapModes(['endpoint', 'midpoint']); });
afterEach(cleanup);

it('click adds, Shift removes only, empty pick clears; none changes geometry/history', () => {
  mount([line('a', 10, 10, 40, 10), line('b', 10, 40, 40, 40)]);
  const geometry = store().entities, undo = store().undoStack, redo = store().redoStack;
  pick(20, 10, false, 'a'); pick(20, 40, false, 'b');
  expect([...store().selectedIds]).toEqual(['a', 'b']);
  pick(20, 10, true, 'a'); expect([...store().selectedIds]).toEqual(['b']);
  pick(20, 10, true, 'a'); expect([...store().selectedIds]).toEqual(['b']);
  pick(300, 300); expect(store().selectedIds.size).toBe(0);
  expect(store().entities).toBe(geometry); expect(store().undoStack).toBe(undo); expect(store().redoStack).toBe(redo);
});

it('selection clicks take keyboard focus from command input so Delete reaches the selected canvas batch', () => {
  render(<MemoryRouter><MiniCad /></MemoryRouter>);
  act(() => {
    store().setEntities([line('a', 10, 10, 40, 10), circle]);
    store().setCamera({ x: 0, y: 0, zoom: 1 });
    store().setSelection(['a', 'circle']);
  });
  const field = screen.getByRole('textbox', { name: 'CAD command' });
  const canvas = screen.getByLabelText('CAD canvas'), original = store().entities;
  field.focus(); fireEvent.change(field, { target: { value: 'abc' } });
  fireEvent.keyDown(document.activeElement!, { key: 'Delete' });
  expect(store().entities).toBe(original); expect(store().undoStack).toHaveLength(0);
  fireEvent.change(field, { target: { value: '' } });
  pick(20, 10);
  expect(document.activeElement).toBe(canvas);
  expect([...store().selectedIds]).toEqual(['a', 'circle']);
  fireEvent.keyDown(document.activeElement!, { key: 'Delete' });
  expect(store().entities.size).toBe(0); expect(store().undoStack).toHaveLength(1);
  const deleted = store().entities;
  fireEvent.keyDown(document.activeElement!, { key: 'z', ctrlKey: true });
  expect(store().entities).toEqual(original); expect([...store().selectedIds]).toEqual(['a', 'circle']);
  for (const [id, entity] of original) expect(store().entities.get(id)).toBe(entity);
  fireEvent.keyDown(document.activeElement!, { key: 'y', ctrlKey: true });
  expect(store().entities).toEqual(deleted); expect(store().undoStack).toHaveLength(1);
  fireEvent.keyDown(document.activeElement!, { key: 'z', ctrlKey: true });
  const restored = store().entities, undo = store().undoStack, redo = store().redoStack;
  field.focus(); pick(300, 300);
  expect(document.activeElement).toBe(canvas); expect(store().selectedIds.size).toBe(0);
  expect(store().entities).toBe(restored); expect(store().undoStack).toBe(undo); expect(store().redoStack).toBe(redo);
});

it('point prompts keep command input focus when a canvas point is accepted', () => {
  render(<MemoryRouter><MiniCad /></MemoryRouter>);
  act(() => { store().setCamera({ x: 0, y: 0, zoom: 1 }); });
  fireEvent.click(screen.getByRole('button', { name: /Line$/ }));
  const field = screen.getByRole('textbox', { name: 'CAD command' });
  expect(document.activeElement).toBe(field);
  pick(200, 200);
  expect(getCadWorkspace().controller.getSnapshot().points).toEqual([{ x: 200, y: 200 }]);
  expect(document.activeElement).toBe(field); expect(store().entities.size).toBe(0);
});

it('picks within6CSSpx consistently at zoom1 and10; hidden excluded and locked inspectable', () => {
  mount([line('a', 10, 10, 40, 10, { locked: true }), line('hidden', 10, 16, 40, 16, { visible: false })]);
  pick(20, 15.9); expect([...store().selectedIds]).toEqual(['a']);
  pick(20, 16.1); expect(store().selectedIds.size).toBe(0);
  act(() => store().setCamera({ zoom: 10 }));
  // Harness coordinates are screen coordinates, converted by production screenToWorld.
  pick(200, 105.9); expect([...store().selectedIds]).toEqual(['a']);
});

it('window contains whole objects while crossing intersects actual segments, not just bounding boxes', () => {
  mount([line('diagonal', 0, 0, 100, 100), line('inside', 5, 95, 7, 95)]);
  box(-1, 89, 11, 101); expect([...store().selectedIds]).toEqual(['inside']);
  box(11, 101, -1, 89); expect([...store().selectedIds]).toEqual(['inside']);
  box(55, 55, 45, 45); expect([...store().selectedIds]).toContain('diagonal');
});

it('crossing circle tests circumference; an inner box and outer corner do not select it', () => {
  mount([circle]);
  box(103, 103, 97, 97); expect(store().selectedIds.size).toBe(0);
  box(121, 121, 116, 116); expect(store().selectedIds.size).toBe(0);
  box(122, 103, 118, 97); expect([...store().selectedIds]).toEqual(['circle']);
});

it('crossing closed path includes closing edge but excludes empty interior', () => {
  mount([path]);
  box(3, 25, -3, 15); expect([...store().selectedIds]).toEqual(['path']);
  pick(200, 200); box(23, 23, 17, 17); expect(store().selectedIds.size).toBe(0);
});

it('Shift window removes matches without adding unselected objects', () => {
  mount([line('a', 10, 10, 20, 10), line('b', 50, 10, 60, 10)]);
  act(() => store().setSelection(['a'])); box(45, 0, 65, 20, true); expect([...store().selectedIds]).toEqual(['a']);
  box(5, 0, 25, 20, true); expect(store().selectedIds.size).toBe(0);
});

it('Escape cancels selection region first and clears selection on second press, including late mouseup', () => {
  render(<MemoryRouter><MiniCad /></MemoryRouter>);
  act(() => { store().setEntities([line('a', 10, 10, 40, 10)]); store().setCamera({ x: 0, y: 0, zoom: 1 }); store().setSelection(['a']); });
  mouse('down', 200, 200); mouse('move', 250, 250);
  fireEvent.keyDown(window, { key: 'Escape' }); mouse('up', 250, 250);
  expect([...store().selectedIds]).toEqual(['a']);
  fireEvent.keyDown(window, { key: 'Escape' }); expect(store().selectedIds.size).toBe(0);
});

it('Undo cancels a selection region without consuming existing geometry history', () => {
  const s = mount([]); act(() => { s.submit('CIRCLE'); s.submit('100,100'); s.submit('20'); });
  const geometry = store().entities, history = store().undoStack;
  mouse('down', 200, 200); mouse('move', 250, 250); act(() => s.undo()); mouse('up', 250, 250);
  expect(store().entities).toBe(geometry); expect(store().undoStack).toBe(history);
});

it('snaps all closed polyline vertices and segment midpoints, including closing edge', () => {
  const s = mount([path]); act(() => s.start('line'));
  pick(39, 39); expect(s.getSnapshot().points).toEqual([{ x: 40, y: 40 }]);
  pick(1, 20); expect(store().getEntitiesArray().at(-1)).toMatchObject({ type: 'LINE', start: { x: 40, y: 40 }, end: { x: 0, y: 20 } });
});

it('snap uses8CSSpx, no synthetic candidate outside radius, independent of grid display', () => {
  const s = mount([line('a', 20, 20, 60, 20)]); act(() => { store().toggleGrid(); s.start('line'); });
  pick(20, 27.9); expect(s.getSnapshot().points).toEqual([{ x: 20, y: 20 }]);
  act(() => s.start('line')); pick(20, 28.1); expect(s.getSnapshot().points).toEqual([{ x: 20, y: 28.100000000000023 }]);
});

it('Center is off by default; settings Cancel preserves modes, Apply enables Center without history', () => {
  render(<MemoryRouter><MiniCad /></MemoryRouter>);
  act(() => { store().setEntities([circle]); store().setCamera({ x: 0, y: 0, zoom: 1 }); });
  const geometry = store().entities, undo = store().undoStack;
  fireEvent.click(screen.getByRole('button', { name: 'Object snap settings' }));
  expect(screen.getByRole('checkbox', { name: 'Center' })).not.toBeChecked();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Center' })); fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Object snap settings' })); expect(screen.getByRole('checkbox', { name: 'Center' })).not.toBeChecked();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Center' })); fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  fireEvent.click(screen.getByRole('button', { name: /Line$/ })); pick(101, 100);
  expect(store().entities).toBe(geometry); expect(store().undoStack).toBe(undo);
  expect(screen.getByRole('status')).toHaveTextContent(/LINE/);
  pick(150, 150); expect(store().getEntitiesArray().at(-1)).toMatchObject({ start: { x: 100, y: 100 } });
});

it('one-point Center override works with OSNAP off and clears after accept without changing defaults', () => {
  render(<MemoryRouter><MiniCad /></MemoryRouter>);
  act(() => { store().setEntities([circle]); store().setCamera({ x: 0, y: 0, zoom: 1 }); });
  fireEvent.click(screen.getByRole('button', { name: 'OSNAP' }));
  fireEvent.click(screen.getByRole('button', { name: /Line$/ }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Snap override for next point' }), { target: { value: 'center' } });
  pick(101, 100); expect(screen.getByRole('combobox', { name: 'Snap override for next point' })).toHaveValue('');
  pick(150, 150); expect(store().getEntitiesArray().at(-1)).toMatchObject({ start: { x: 100, y: 100 }, end: { x: 150, y: 150 } });
});

it('crossing predicates independently include tangencies and closing edges, reject empty interiors', () => {
  expect(regionEntities([path], { x: 3, y: 25 }, { x: -3, y: 15 })).toEqual(['path']);
  expect(regionEntities([{ ...path, closed: false }], { x: 3, y: 25 }, { x: -3, y: 15 })).toEqual([]);
  expect(regionEntities([circle], { x: 125, y: 105 }, { x: 120, y: 95 })).toEqual(['circle']);
  expect(regionEntities([circle], { x: 79, y: 79 }, { x: 121, y: 121 })).toEqual(['circle']);
  expect(regionEntities([circle], { x: 81, y: 79 }, { x: 121, y: 121 })).toEqual([]);
});

it('snap radius scales at zoom10; hidden targets excluded while locked targets remain eligible', () => {
  const s = mount([line('a', 20, 20, 60, 20, { locked: true }), line('hidden', 21, 20, 21, 60, { visible: false })]);
  act(() => { store().setCamera({ zoom: 10 }); s.start('line'); });
  pick(200, 207.9); expect(s.getSnapshot().points).toEqual([{ x: 20, y: 20 }]);
  act(() => s.start('line')); pick(200, 208.1); expect(s.getSnapshot().points[0].y).toBeCloseTo(20.81);
  act(() => s.start('line')); pick(210, 400); expect(s.getSnapshot().points).toEqual([{ x: 21, y: 40 }]);
});

it('typed point takes precedence over override, invalid text retains it and local Undo clears it', () => {
  const s = mount([circle]);
  act(() => { s.start('line'); s.setSnapOverride('center'); s.submit('NaN,0'); });
  expect(s.getSnapshot().snapOverride).toBe('center');
  act(() => s.submit('101,100')); expect(s.getSnapshot().points).toEqual([{ x: 101, y: 100 }]);
  expect(s.getSnapshot().snapOverride).toBeNull();
  act(() => { s.submit('150,100'); s.setSnapOverride('center'); s.undo(); });
  expect(s.getSnapshot().snapOverride).toBeNull();
});

it('settings Escape and empty running set preserve redo and geometry; dialog traps focus and blocks shortcuts', () => {
  render(<MemoryRouter><MiniCad /></MemoryRouter>);
  const submit = (value: string) => { fireEvent.change(screen.getByRole('textbox', { name: 'CAD command' }), { target: { value } }); fireEvent.submit(screen.getByRole('textbox', { name: 'CAD command' }).closest('form')!); };
  submit('CIRCLE'); submit('100,100'); submit('20'); submit('UNDO');
  const entities = store().entities, redo = store().redoStack;
  const opener = screen.getByRole('button', { name: 'Object snap settings' });
  opener.focus(); fireEvent.click(opener);
  const first = screen.getByRole('checkbox', { name: 'Endpoint' }); expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: 'Tab', shiftKey: true }); expect(screen.getByRole('button', { name: 'Apply' })).toHaveFocus();
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true }); expect(store().redoStack).toBe(redo);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Center' })); fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); expect(opener).toHaveFocus();
  fireEvent.click(opener); expect(screen.getByRole('checkbox', { name: 'Center' })).not.toBeChecked();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Endpoint' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Midpoint' })); fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(store().entities).toBe(entities); expect(store().redoStack).toBe(redo);
});

it('override gates on active point prompt and clears on Escape or tool change without changing defaults', () => {
  const s = mount([circle]);
  act(() => s.setSnapOverride('center')); expect(s.snapAt({ x: 100, y: 100 })).toBeNull();
  act(() => { s.start('line'); s.setSnapOverride('center'); }); expect(s.snapAt({ x: 100, y: 100 })?.type).toBe('center');
  act(() => s.escape()); expect(s.getSnapshot().snapOverride).toBeNull(); expect(s.snapAt({ x: 100, y: 100 })).toBeNull();
  act(() => { s.start('line'); s.setSnapOverride('center'); s.start('circle'); });
  expect(s.getSnapshot().snapOverride).toBeNull(); expect(s.getSnapshot().snapModes).toEqual(['endpoint', 'midpoint']);
});

it('rejected rectangle point retains override until valid point acceptance', () => {
  const s = mount([]);
  act(() => { s.start('rectangle'); s.submit('0,0'); s.setSnapOverride('endpoint'); s.submit('10,0'); });
  expect(s.getSnapshot().snapOverride).toBe('endpoint'); expect(store().entities.size).toBe(0);
  act(() => s.submit('10,10')); expect(s.getSnapshot().snapOverride).toBeNull(); expect(store().entities.size).toBe(1);
});
