import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { cadIsDirty, getCadWorkspace, resetCadDrawing } from '../workspaceSession';

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }));
vi.mock('../MiniCadCanvas', () => ({ MiniCadCanvas: () => <div tabIndex={0} aria-label="CAD canvas" /> }));
import MiniCad from '../../../pages/MiniCad';

vi.stubGlobal('crypto', webcrypto);
const source = readFileSync('../debug_output/cad-mvp/selection-live-20261121/selection-snap-fixture.dxf', 'utf8');
const store = () => useEditorStore.getState();
const session = () => getCadWorkspace().controller;
const field = () => screen.getByRole('textbox', { name: 'CAD command' });
const button = (name: string) => screen.getByRole('button', { name });
function type(text: string) { fireEvent.change(field(), { target: { value: text } }); }
function enter(text: string) { type(text); fireEvent.submit(field().closest('form')!); }
function shortcut(key: string, shiftKey = false) { fireEvent.keyDown(field(), { key, ctrlKey: true, shiftKey }); }
async function mountSource() {
  render(<MemoryRouter><MiniCad /></MemoryRouter>);
  fireEvent.click(button('Open DXF'));
  await screen.findByRole('dialog', { name: 'DXF inventory' });
  fireEvent.click(button('Mở bản vẽ'));
  await waitFor(() => expect(store().entities.size).toBe(4));
  await act(async () => { await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); });
  expect(cadIsDirty()).toBe(false);
}
beforeEach(() => {
  store().reset(); resetCadDrawing();
  vi.mocked(open).mockReset().mockResolvedValue('original.dxf');
  vi.mocked(invoke).mockReset().mockImplementation(async cmd => {
    if (cmd === 'read_dxf_file') return source;
    throw new Error('Unexpected write/native command: ' + cmd);
  });
});
afterEach(cleanup);

it('repeats LINE segments, cancels candidate before local Undo, resumes the surviving base and finishes without an extra transaction', async () => {
  await mountSource();
  fireEvent.click(screen.getByRole('button', { name: /Line$/ }));
  enter('20,150'); enter('80,150'); enter('80,200');
  expect(store().entities.size).toBe(6); expect(store().undoStack).toHaveLength(2);
  const geometry = store().entities, history = store().undoStack;
  type('100,220'); shortcut('z');
  expect(store().entities).toBe(geometry); expect(store().undoStack).toBe(history); expect(field()).toHaveValue('');
  enter('U'); expect(store().entities.size).toBe(5); expect(session().getSnapshot().points).toEqual([{ x: 80, y: 150 }]);
  enter('@40,30'); expect([...store().entities.values()].slice(-1)[0]).toMatchObject({ type: 'LINE', start: { x: 80, y: 150 }, end: { x: 120, y: 180 } });
  const result = store().entities, finalHistory = store().undoStack;
  enter(''); expect(session().getSnapshot().tool).toBe('select'); expect(store().entities).toBe(result); expect(store().undoStack).toBe(finalHistory);
  fireEvent.click(button('Undo')); shortcut('z'); expect(store().entities.size).toBe(4); expect(cadIsDirty()).toBe(false);
  shortcut('z', true); enter('REDO'); expect(store().entities).toEqual(result); expect(store().undoStack).toEqual(finalHistory);
});

it('cancels the LINE base after its last local segment is undone and retains idle Redo identity', async () => {
  await mountSource(); enter('LINE'); enter('20,150'); enter('80,150');
  const line = [...store().entities.values()].slice(-1)[0];
  enter('U'); const redo = store().redoStack;
  enter('U'); expect(session().getSnapshot().tool).toBe('select'); expect(session().getSnapshot().points).toEqual([]);
  expect(store().redoStack).toBe(redo); expect(cadIsDirty()).toBe(false);
  fireEvent.click(button('Redo')); expect(store().entities.get(line.id)).toBe(line); expect(store().entities.size).toBe(5);
});

it('creates analytic circles from a circumference point and both valid radius boundaries', async () => {
  await mountSource();
  for (const [center, radiusOrPoint, expected] of [
    ['210,150', '240,190', 50], ['0,0', '1.000001e-7', 1.000001e-7], ['0,0', '1000000', 1000000],
  ] as const) {
    enter('CIRCLE'); enter(center); enter(radiusOrPoint);
    const circle = [...store().entities.values()].slice(-1)[0];
    expect(circle.type).toBe('CIRCLE');
    if (circle.type !== 'CIRCLE') throw new Error('Expected analytic circle');
    expect(circle.radius).toBeCloseTo(expected, 14); expect(store().entities.size).toBe(5); expect(store().undoStack).toHaveLength(1);
    shortcut('z'); expect(cadIsDirty()).toBe(false); shortcut('y'); expect(store().entities.get(circle.id)).toBe(circle); shortcut('z');
  }
});

it('round-trips every exposed edit path through one ordered Undo/Redo history without native writes', async () => {
  await mountSource();
  const workspace = getCadWorkspace(), originalSource = workspace.source, baseline = workspace.baseline;
  const snapshots = [store().entities];
  const save = (count: number) => { expect(store().entities.size).toBe(count); expect(store().undoStack).toHaveLength(snapshots.length); snapshots.push(store().entities); };
  enter('LINE'); enter('20,150'); enter('80,150'); enter(''); save(5);
  enter('CIRCLE'); enter('150,150'); enter('12'); save(6);
  enter('PLINE'); enter('20,220'); enter('80,220'); enter('80,250'); enter(''); save(7);
  enter('RECTANG'); enter('100,220'); enter('140,250'); save(8);
  enter('ALL'); enter('MOVE'); enter('0,0'); enter('@10,20'); save(8);
  enter('COPY'); enter('0,0'); enter('@0,100'); enter(''); save(16);
  expect([...snapshots[5].keys()].every(id => snapshots[6].has(id))).toBe(true);
  expect([...snapshots[6].keys()].filter(id => !snapshots[5].has(id))).toHaveLength(8);
  fireEvent.click(button('Delete')); save(8);
  const assertState = (i: number) => {
    expect(store().entities).toEqual(snapshots[i]);
    for (const [id, entity] of snapshots[i]) expect(store().entities.get(id)).toBe(entity);
    expect(store().undoStack).toHaveLength(i); expect(store().redoStack).toHaveLength(7 - i);
    expect(workspace.source).toBe(originalSource); expect(workspace.baseline).toBe(baseline); expect(cadIsDirty()).toBe(i !== 0);
  };
  for (let i = 6; i >= 0; i--) { if (i % 2) shortcut('z'); else fireEvent.click(button('Undo')); assertState(i); }
  expect(button('Undo')).toBeDisabled();
  for (let i = 1; i <= 7; i++) { if (i % 2) shortcut('y'); else fireEvent.click(button('Redo')); assertState(i); }
  expect(button('Redo')).toBeDisabled();
  expect(vi.mocked(invoke).mock.calls.every(([cmd]) => cmd === 'read_dxf_file')).toBe(true);
});

it('branches at the same history depth, preserves redo for invalid/no-op/cancel, and restores the clean source', async () => {
  await mountSource();
  enter('CIRCLE'); enter('150,150'); enter('12'); const first = store().entities;
  shortcut('z'); const redo = store().redoStack, clean = store().entities;
  enter('LINE'); enter('20,150'); enter('20,150'); enter('1000001,0'); fireEvent.keyDown(field(), { key: 'Escape' });
  expect(store().entities).toBe(clean); expect(store().redoStack).toBe(redo); expect(cadIsDirty()).toBe(false);
  enter('ALL'); enter('MOVE'); enter('0,0'); enter('@0,0'); fireEvent.keyDown(field(), { key: 'Escape' });
  expect(store().entities).toBe(clean); expect(store().redoStack).toBe(redo);
  enter('CIRCLE'); enter('150,150'); type('16'); fireEvent.keyDown(field(), { key: 'Escape' }); fireEvent.keyDown(field(), { key: 'Escape' });
  expect(store().entities).toBe(clean); expect(store().redoStack).toBe(redo);
  enter('CIRCLE'); enter('150,150'); enter('16'); const branch = store().entities;
  expect(branch).not.toEqual(first); expect(store().undoStack).toHaveLength(1); expect(store().redoStack).toHaveLength(0); expect(cadIsDirty()).toBe(true); expect(button('Redo')).toBeDisabled();
  shortcut('z'); expect(cadIsDirty()).toBe(false); shortcut('y'); expect(store().entities).toEqual(branch); expect(cadIsDirty()).toBe(true);
});

it('protects canvas selection from Delete in the input and batches keyboard and toolbar Delete with exact Undo/Redo', async () => {
  await mountSource(); enter('ALL');
  const original = store().entities, ids = store().selectedIds;
  field().focus(); type('abc'); fireEvent.keyDown(field(), { key: 'Delete' });
  expect(store().entities).toBe(original); expect(store().selectedIds).toBe(ids); expect(store().undoStack).toHaveLength(0);
  type(''); const canvas = screen.getByLabelText('CAD canvas'); canvas.focus(); fireEvent.keyDown(canvas, { key: 'Delete' });
  expect(store().entities.size).toBe(0); expect(store().undoStack).toHaveLength(1);
  fireEvent.click(button('Undo')); expect(store().entities).toEqual(original); expect(store().selectedIds).toEqual(ids);
  fireEvent.click(button('Delete')); expect(store().entities.size).toBe(0); expect(store().undoStack).toHaveLength(1);
  shortcut('z'); expect(store().entities).toEqual(original); shortcut('y'); expect(store().entities.size).toBe(0);
});
