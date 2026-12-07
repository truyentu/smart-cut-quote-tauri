import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { getCadWorkspace, resetCadDrawing } from '../workspaceSession';
import { createMiniCadSession } from '../session';
import MiniCad from '../../../pages/MiniCad';

// Replace native canvas rendering only; keep production handlers, session, geometry and history.
vi.mock('react-konva', () => {
  const Shape = ({ children }: any) => <span>{children}</span>;
  return {
    Stage: ({ children, onMouseDown, onMouseMove, onMouseUp }: any) => {
      const event = (e: any) => ({ evt: e.nativeEvent, target: { getStage: () => ({ getPointerPosition: () => ({ x: e.clientX, y: e.clientY }) }) } });
      return <div data-testid="stage" onMouseDown={e => onMouseDown(event(e))} onMouseMove={e => onMouseMove(event(e))} onMouseUp={e => onMouseUp(event(e))}>{children}</div>;
    },
    Layer: Shape, Group: Shape, Rect: Shape, RegularPolygon: Shape,
    Line: (props: any) => <span data-testid={props.stroke === '#ffcf65' ? 'ghost-line' : undefined} data-points={JSON.stringify(props.points)} />,
    Circle: (props: any) => <span data-testid={props.stroke === '#ffcf65' ? 'ghost-circle' : undefined} data-radius={props.radius} />,
  };
});

const store = () => useEditorStore.getState();
const session = () => getCadWorkspace().controller;
const field = () => screen.getByRole('textbox', { name: 'CAD command' });
function type(text: string) { fireEvent.change(field(), { target: { value: text } }); }
function enter(text: string) { type(text); fireEvent.submit(field().closest('form')!); }
function mount() { render(<MemoryRouter><MiniCad /></MemoryRouter>); }
function drawLine() { enter('LINE'); enter('0,0'); enter('100,0'); enter(''); }
beforeEach(() => { store().reset(); resetCadDrawing(); });
afterEach(cleanup);

it('previews an absolute point while typing and accepts it only on Enter', () => {
  mount(); enter('LINE');
  const entities = store().entities, undo = store().undoStack, redo = store().redoStack;
  type('10,20');
  expect(screen.getByLabelText('Point preview')).toHaveTextContent('10, 20');
  expect(session().getSnapshot().points).toEqual([]);
  expect(store().entities).toBe(entities); expect(store().undoStack).toBe(undo); expect(store().redoStack).toBe(redo);
  fireEvent.submit(field().closest('form')!);
  expect(session().getSnapshot().points).toEqual([{ x: 10, y: 20 }]);
  expect(screen.queryByLabelText('Point preview')).not.toBeInTheDocument(); expect(field()).toHaveValue('');
});

it('uses the accepted base for relative and CCW degree polar previews without premature commits', () => {
  mount(); enter('LINE'); enter('10,20'); type('@5,-2');
  expect(screen.getByLabelText('Point preview')).toHaveTextContent('15, 18');
  expect(store().entities.size).toBe(0);
  type('@10<90'); expect(screen.getByLabelText('Point preview')).toHaveTextContent('10, 30');
  fireEvent.submit(field().closest('form')!);
  expect(store().getEntitiesArray()[0]).toMatchObject({ start: { x: 10, y: 20 }, end: { x: 10, y: 30 } });
  expect(store().undoStack).toHaveLength(1);
});

it('replaces a valid candidate with invalid or empty text without accepting the previous point', () => {
  mount(); enter('LINE'); enter('10,20');
  for (const invalid of ['NaN,0', 'Infinity,0', '1000001,0', '@-2<90', '10,20', '']) {
    type('30,40'); expect(screen.getByLabelText('Point preview')).toBeInTheDocument();
    type(invalid); expect(screen.queryByLabelText('Point preview')).not.toBeInTheDocument();
    if (invalid) fireEvent.submit(field().closest('form')!);
    expect(store().entities.size).toBe(0); expect(session().getSnapshot().points).toEqual([{ x: 10, y: 20 }]);
  }
});

it('Escape cancels only the typed preview first, then cancels the tool', () => {
  mount(); enter('LINE'); enter('10,20'); type('30,40');
  fireEvent.keyDown(field(), { key: 'Escape' });
  expect(session().getSnapshot().tool).toBe('line'); expect(session().getSnapshot().points).toEqual([{ x: 10, y: 20 }]);
  expect(screen.queryByLabelText('Point preview')).not.toBeInTheDocument(); expect(field()).toHaveValue('');
  fireEvent.keyDown(field(), { key: 'Escape' }); expect(session().getSnapshot().tool).toBe('select');
});

it('Undo cancels the pending endpoint before undoing an already committed LINE segment', () => {
  mount(); enter('LINE'); enter('0,0'); enter('100,0'); type('@0,50');
  const geometry = store().entities, history = store().undoStack;
  fireEvent.keyDown(field(), { key: 'z', ctrlKey: true });
  expect(store().entities).toBe(geometry); expect(store().undoStack).toBe(history);
  expect(session().getSnapshot().points).toEqual([{ x: 100, y: 0 }]);
  expect(field()).toHaveValue('');
  fireEvent.keyDown(field(), { key: 'z', ctrlKey: true }); expect(store().entities.size).toBe(0);
});

it('candidate edits, view changes and cancellation preserve an existing redo branch', () => {
  mount(); drawLine(); enter('UNDO'); enter('LINE'); enter('10,20');
  const redo = store().redoStack, geometry = store().entities;
  type('30,40'); act(() => store().setCamera({ zoom: 7 }));
  fireEvent.click(screen.getByRole('button', { name: 'Grid' }));
  expect(screen.getByLabelText('Point preview')).toHaveTextContent('30, 40');
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(store().redoStack).toBe(redo); expect(store().entities).toBe(geometry);
  expect(session().getSnapshot().points).toEqual([{ x: 10, y: 20 }]);
});

it('previews a positive circle radius and rejects invalid replacements before accepting one circle', () => {
  mount(); enter('CIRCLE'); enter('50,40'); type('15');
  expect(screen.getByLabelText('Point preview')).toHaveTextContent(/15/);
  expect(screen.getByTestId('ghost-circle')).toHaveAttribute('data-radius', '15');
  expect(store().entities.size).toBe(0);
  for (const value of ['0', '-1', '1000001']) { type(value); expect(screen.queryByLabelText('Point preview')).not.toBeInTheDocument(); }
  enter('15'); expect(store().getEntitiesArray()[0]).toMatchObject({ type: 'CIRCLE', center: { x: 50, y: 40 }, radius: 15 });
});

it.each(['0', '-1', '1e-7', 'NaN', 'Infinity', '1e309', '1000001'])('reports Circle radius bounds for %s without changing its center or history', invalid => {
  mount(); drawLine(); enter('UNDO'); enter('CIRCLE'); enter('20,40');
  const entities = store().entities, undo = store().undoStack, redo = store().redoStack;
  type('12'); expect(screen.getByTestId('ghost-circle')).toHaveAttribute('data-radius', '12');
  enter(invalid);
  expect(screen.getByRole('status')).toHaveTextContent(/Bán kính.*1e-7.*1\.000\.000 mm/);
  expect(session().getInputCandidate()).toBeNull();
  expect(session().getSnapshot().points).toEqual([{ x: 20, y: 40 }]);
  expect(store().entities).toBe(entities); expect(store().undoStack).toBe(undo); expect(store().redoStack).toBe(redo);
  enter('12'); expect(store().getEntitiesArray()).toEqual([expect.objectContaining({ type: 'CIRCLE', center: { x: 20, y: 40 }, radius: 12 })]);
});

it('shares the typed endpoint between the canvas ghost and acquisition ahead of pointer snaps', () => {
  mount(); enter('LINE'); enter('0,0');
  act(() => store().setCamera({ x: 0, y: 0, zoom: 1 }));
  type('100,0');
  fireEvent.mouseMove(screen.getByTestId('stage'), { clientX: 4, clientY: 475 });
  expect(screen.getByTestId('ghost-line')).toHaveAttribute('data-points', '[0,0,100,0]');
  fireEvent.mouseDown(screen.getByTestId('stage'), { button: 0, clientX: 4, clientY: 475 });
  expect(store().getEntitiesArray()[0]).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 100, y: 0 } });
  expect(field()).toHaveValue('');
});

it('clears a candidate when switching tools and does not treat the old text as a new tool point', () => {
  mount(); enter('LINE'); type('10,20');
  fireEvent.click(screen.getByRole('button', { name: /Circle$/ }));
  expect(screen.queryByLabelText('Point preview')).not.toBeInTheDocument(); expect(field()).toHaveValue('');
  expect(session().getSnapshot().tool).toBe('circle'); expect(session().getSnapshot().points).toEqual([]);
});

it('rejects a candidate captured before the document changes instead of re-parsing it on Enter', () => {
  mount(); enter('LINE'); enter('0,0'); type('100,0');
  act(() => store().setEntities([]));
  expect(screen.queryByLabelText('Point preview')).not.toBeInTheDocument();
  fireEvent.submit(field().closest('form')!);
  expect(store().entities.size).toBe(0); expect(store().undoStack).toHaveLength(0);
  expect(screen.getByRole('status')).toHaveTextContent(/thay đổi|nhập lại/i);
});

it('rejects a Move candidate when selection membership changes after preview', () => {
  mount(); drawLine(); enter('ALL'); enter('MOVE'); enter('0,0'); type('@10,20');
  const geometry = store().entities, history = store().undoStack;
  act(() => store().setSelection([])); fireEvent.submit(field().closest('form')!);
  expect(store().entities).toBe(geometry); expect(store().undoStack).toBe(history);
  expect(screen.queryByLabelText('Point preview')).not.toBeInTheDocument();
});

it('modal entry cancels a pending candidate and cannot restore it after Escape', () => {
  mount(); enter('LINE'); enter('0,0'); type('100,0');
  fireEvent.click(screen.getByRole('button', { name: 'Object snap settings' }));
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByLabelText('Point preview')).not.toBeInTheDocument(); expect(field()).toHaveValue('');
  fireEvent.submit(field().closest('form')!); expect(store().entities.size).toBe(0);
});

it('consumes one-point snap override on preview cancel and keeps defaults/history unchanged', () => {
  const s = createMiniCadSession(); s.start('line'); s.setSnapOverride('center');
  s.previewInput('10,20'); const history = store().undoStack;
  expect(s.getInputCandidate()?.point).toEqual({ x: 10, y: 20 });
  s.escape(); expect(s.getSnapshot().snapOverride).toBeNull(); expect(s.getSnapshot().snapModes).toEqual(['endpoint', 'midpoint']);
  expect(s.getSnapshot().tool).toBe('line'); expect(store().undoStack).toBe(history);
});

it('never accepts a stale candidate after a direct accepted point changes the prompt base', () => {
  const s = createMiniCadSession(); s.start('line'); s.submit('0,0');
  s.previewInput('@10,20'); s.point({ x: 5, y: 0 });
  const geometry = store().entities, history = store().undoStack;
  s.submitInput('@10,20');
  expect(store().entities).toBe(geometry); expect(store().undoStack).toBe(history);
  expect(s.getSnapshot().points).toEqual([{ x: 5, y: 0 }]);
});

it('invalid typed input suppresses the old hover ghost and cannot fall back to a snapped click', () => {
  mount(); enter('LINE'); enter('0,0');
  act(() => store().setCamera({ x: 0, y: 0, zoom: 1 }));
  fireEvent.mouseMove(screen.getByTestId('stage'), { clientX: 50, clientY: 450 });
  expect(screen.getByTestId('ghost-line')).toBeInTheDocument();
  type('NaN,0'); expect(screen.queryByTestId('ghost-line')).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByTestId('stage'), { button: 0, clientX: 50, clientY: 450 });
  expect(store().entities.size).toBe(0); expect(session().getSnapshot().points).toEqual([{ x: 0, y: 0 }]);
});

it('refused global Redo keeps both candidate and text until explicit acceptance or cancellation', () => {
  mount(); drawLine(); enter('UNDO'); enter('LINE'); enter('0,0'); type('20,30');
  const redo = store().redoStack;
  fireEvent.keyDown(field(), { key: 'y', ctrlKey: true });
  expect(field()).toHaveValue('20,30'); expect(screen.getByLabelText('Point preview')).toHaveTextContent('20, 30');
  expect(store().redoStack).toBe(redo); expect(store().entities.size).toBe(0);
});

it('accept and cancel preview buttons share Enter/Escape behavior without duplicate commits', () => {
  mount(); enter('LINE'); type('0,0'); fireEvent.click(screen.getByRole('button', { name: 'Nhận điểm' }));
  type('30,40'); fireEvent.click(screen.getByRole('button', { name: 'Hủy điểm' }));
  expect(session().getSnapshot().points).toEqual([{ x: 0, y: 0 }]); expect(store().entities.size).toBe(0);
  type('30,40'); fireEvent.click(screen.getByRole('button', { name: 'Nhận điểm' }));
  expect(store().entities.size).toBe(1); expect(store().undoStack).toHaveLength(1); expect(field()).toHaveValue('');
});
