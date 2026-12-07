import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import type { CADEntity } from '../../../lib/dxf-editor/types';
import { createMiniCadSession } from '../session';
import { MiniCadCanvas } from '../MiniCadCanvas';

// Mock native shapes only; exercise the real renderer, session, store and history.
vi.mock('react-konva', () => {
  const Shape = ({ children, id, stroke }: any) => <span data-testid={id || undefined} data-stroke={stroke}>{children}</span>;
  return { Stage: Shape, Layer: Shape, Line: Shape, Circle: Shape, Rect: Shape, Group: Shape, RegularPolygon: Shape };
});

const store = () => useEditorStore.getState();
const source: CADEntity[] = [
  { id: 'line', type: 'LINE', start: { x: 80, y: 0 }, end: { x: 180, y: 100 }, layer: '0', color: '#ffffff', visible: true, locked: false },
  { id: 'circle', type: 'CIRCLE', center: { x: 240, y: 50 }, radius: 20, layer: '0', color: '#ffffff', visible: true, locked: false },
];
function mount() {
  store().setEntities(source); store().setSelection(source.map(e => e.id));
  const session = createMiniCadSession();
  render(<MiniCadCanvas session={session} onCursor={() => {}} onSize={() => {}} />);
  act(() => { session.start('copy'); session.submit('10,20'); });
  return session;
}
function place(session: ReturnType<typeof mount>, point: string) {
  const before = new Set(store().entities.keys());
  act(() => { session.previewInput(point); session.acceptInput(); });
  return [...store().entities.values()].filter(e => !before.has(e.id));
}
const stroke = (entity: CADEntity) => screen.getByTestId(entity.id).getAttribute('data-stroke');
beforeEach(() => store().reset());
afterEach(cleanup);

it('highlights only the latest Copy batch while preserving the original selection, base and styles', () => {
  const session = mount(), first = place(session, '@0,100');
  expect(first).toHaveLength(2);
  first.forEach(e => expect(stroke(e)).toBe('#ffcf65'));
  const second = place(session, '@0,-100');
  expect(second).toHaveLength(2); expect(new Set([...first, ...second].map(e => e.id)).size).toBe(4);
  expect(second[0]).toMatchObject({ start: { x: 80, y: -100 }, end: { x: 180, y: 0 } });
  expect(second[1]).toMatchObject({ center: { x: 240, y: -50 }, radius: 20 });
  expect(session.getSnapshot().points).toEqual([{ x: 10, y: 20 }]);
  expect([...store().selectedIds]).toEqual(['line', 'circle']);
  source.forEach(e => { expect(store().entities.get(e.id)).toBe(e); expect(stroke(e)).toBe('#0066FF'); });
  [...first, ...second].forEach(e => expect(e).toMatchObject({ color: '#ffffff', layer: '0', visible: true, locked: false }));
  first.forEach(e => expect(stroke(e)).toBe('#ffffff'));
  second.forEach(e => expect(stroke(e)).toBe('#ffcf65'));
  expect(store().undoStack).toHaveLength(2);
});

it('separates preview, active-command and document Undo and restores exact Copy identities on Redo', () => {
  const session = mount(); place(session, '@0,100');
  const second = place(session, '@0,-100'), document = store().entities, history = store().undoStack;
  act(() => { session.previewInput('@20,0'); session.undo(); });
  expect(store().entities).toBe(document); expect(store().undoStack).toBe(history);
  second.forEach(e => expect(stroke(e)).toBe('#ffcf65'));
  act(() => session.undo());
  expect(session.getSnapshot().tool).toBe('select'); expect(store().entities).toBe(document);
  second.forEach(e => expect(stroke(e)).toBe('#ffffff'));
  act(() => session.undo()); expect(store().entities.size).toBe(4);
  act(() => session.redo());
  expect([...store().entities]).toEqual([...document]);
  second.forEach(e => expect(store().entities.get(e.id)).toBe(e));
  expect([...store().selectedIds]).toEqual(['line', 'circle']);
});

it.each(['cancel', 'switch'] as const)('clears Copy feedback on %s without touching committed geometry or history', action => {
  const session = mount(), copies = place(session, '@0,100');
  const document = store().entities, undo = store().undoStack, redo = store().redoStack;
  act(() => { if (action === 'cancel') session.cancel(); else session.start('line'); });
  copies.forEach(e => expect(stroke(e)).toBe('#ffffff'));
  expect(store().entities).toBe(document); expect(store().undoStack).toBe(undo); expect(store().redoStack).toBe(redo);
  expect([...store().selectedIds]).toEqual(['line', 'circle']);
});

it('does not apply old result feedback to replacement geometry reusing a Copy ID', () => {
  const session = mount(), copies = place(session, '@0,100');
  expect(stroke(copies[0])).toBe('#ffcf65');
  act(() => store().setEntities([...source, ...copies.map(e => ({ ...e }))]));
  copies.forEach(e => expect(stroke(e)).toBe('#ffffff'));
});

it('keeps the last accepted Copy feedback and history across rejected zero or invalid destinations', () => {
  const session = mount(), copies = place(session, '@0,100');
  const document = store().entities, history = store().undoStack;
  for (const text of ['@0,0', 'NaN,0', '1000001,0']) {
    act(() => { session.previewInput(text); session.submitInput(text); });
    expect(store().entities).toBe(document); expect(store().undoStack).toBe(history);
    copies.forEach(e => expect(stroke(e)).toBe('#ffcf65'));
    expect(session.getSnapshot().points).toEqual([{ x: 10, y: 20 }]);
  }
  expect(place(session, '@0,-100')).toHaveLength(2);
  expect(store().undoStack).toHaveLength(2);
});

it('moves a LINE/CIRCLE batch atomically with stable IDs/styles and preserves Redo across zero/cancel', () => {
  const session = mount();
  act(() => { session.start('move'); session.submit('10,20'); session.previewInput('@15,-10'); });
  const original = store().entities;
  expect(store().undoStack).toHaveLength(0); expect([...original.values()]).toEqual(source);
  act(() => session.acceptInput());
  const moved = store().entities;
  expect([...moved.keys()]).toEqual(['line', 'circle']);
  expect(moved.get('line')).toEqual({ ...source[0], start: { x: 95, y: -10 }, end: { x: 195, y: 90 } });
  expect(moved.get('circle')).toEqual({ ...source[1], center: { x: 255, y: 40 } });
  expect(store().undoStack).toHaveLength(1);
  act(() => session.undo());
  expect([...store().entities]).toEqual([...original]);
  const redo = store().redoStack;
  act(() => {
    session.start('move'); session.submit('10,20');
    session.previewInput('@0,0'); session.submitInput('@0,0');
    session.previewInput('@25,5'); session.escape(); session.escape();
  });
  expect([...store().entities]).toEqual([...original]);
  expect(store().undoStack).toHaveLength(0); expect(store().redoStack).toBe(redo);
  expect([...store().selectedIds]).toEqual(['line', 'circle']);
  act(() => session.redo()); expect([...store().entities]).toEqual([...moved]);
});
