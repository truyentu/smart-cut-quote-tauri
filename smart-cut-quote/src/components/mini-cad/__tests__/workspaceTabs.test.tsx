import { webcrypto } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import * as cad from '../workspaceSession';
import { getLayerDocument, createLayer, bindLayerDocument } from '../layerDocument';
vi.mock('../MiniCadCanvas', () => ({ MiniCadCanvas: () => <div aria-label="CAD canvas" /> }));
import MiniCad from '../../../pages/MiniCad';
vi.stubGlobal('crypto', webcrypto);
const store = () => useEditorStore.getState();
const active = () => cad.getCadWorkspace();
let detach: (() => void) | undefined;
beforeEach(() => { store().reset(); cad.resetCadDrawing(); });
afterEach(() => { cleanup(); detach?.(); detach = undefined; });
function line() { const s = active().controller; ['LINE', '0,0', '20,0', ''].forEach(s.submit); }
function enter(text: string) {
  const input = screen.getByRole('textbox', { name: 'CAD command' });
  fireEvent.change(input, { target: { value: text } }); fireEvent.submit(input.closest('form')!);
}

describe('document ownership and tab lifecycle', () => {
  it('New preserves committed A and gives B an independent empty document/history/camera', () => {
    detach = cad.attachCadWorkspace(); line();
    const a = active(); const map = store().entities, undo = store().undoStack;
    store().setSelection([...map.keys()]); store().setCamera({ x: 123, y: -45, zoom: 7 }); store().toggleGrid();
    const selection = store().selectedIds, camera = store().camera, settings = store().settings;
    cad.createCadDrawing(); const b = active();
    expect(b.id).not.toBe(a.id); expect(store().entities.size).toBe(0); expect(store().undoStack).toHaveLength(0);
    expect(cad.cadIsDirty()).toBe(false); expect(store().camera).not.toBe(camera);
    b.controller.submit('CIRCLE'); b.controller.submit('50,40'); b.controller.submit('5');
    const bmap = store().entities, bhistory = store().undoStack;
    cad.switchCadDrawing(a.id);
    expect(store().entities).toBe(map); expect(store().undoStack).toBe(undo); expect(store().selectedIds).toBe(selection);
    expect(store().camera).toBe(camera); expect(store().settings).toBe(settings); expect(cad.cadIsDirty()).toBe(true);
    active().controller.undo(); expect(store().entities.size).toBe(0);
    cad.switchCadDrawing(b.id); expect(store().entities).toBe(bmap); expect(store().undoStack).toBe(bhistory);
    active().controller.undo(); expect(store().entities.size).toBe(0);
    cad.switchCadDrawing(a.id); active().controller.redo(); expect(store().entities).toEqual(map);
  });

  it('switch cancels drafts while preserving isolation and document layer metadata', () => {
    detach = cad.attachCadWorkspace(); line(); const a = active();
    const layered = createLayer(store().entities, 'CUT', {}); useEditorStore.setState({ entities: layered });
    store().setSelection([...layered.keys()]); a.controller.advanced.isolate();
    const mask = a.controller.advanced.getSnapshot().mask, doc = getLayerDocument(layered);
    a.controller.start('line'); a.controller.submit('100,100'); a.controller.previewInput('120,120');
    cad.createCadDrawing(); expect(getLayerDocument(store().entities).layers.size).toBe(1);
    cad.switchCadDrawing(a.id);
    expect(a.controller.getSnapshot().tool).toBe('select'); expect(a.controller.getSnapshot().points).toHaveLength(0);
    expect(a.controller.getInputCandidate()).toBeNull(); expect(a.controller.advanced.getSnapshot().mask).toBe(mask);
    expect(getLayerDocument(store().entities)).toBe(doc); expect(store().entities).toBe(layered);
  });

  it('dirty-close refusal preserves both tabs; discard removes only the named inactive tab', () => {
    detach = cad.attachCadWorkspace(); line(); const a = active(); cad.createCadDrawing();
    const b = active(), map = store().entities;
    expect(cad.closeCadDrawing(a.id)).toBe(false); expect(cad.getCadTabs()).toHaveLength(2);
    expect(active()).toBe(b); expect(store().entities).toBe(map);
    expect(cad.closeCadDrawing(a.id, true)).toBe(true);
    expect(cad.getCadTabs()).toHaveLength(1); expect(active()).toBe(b); expect(store().entities).toBe(map);
  });

  it('clean close selects its neighbor; final close creates one clean scratch', () => {
    detach = cad.attachCadWorkspace(); const a = active(); cad.createCadDrawing(); const b = active();
    expect(cad.closeCadDrawing(b.id)).toBe(true); expect(active()).toBe(a);
    expect(cad.closeCadDrawing(a.id)).toBe(true); expect(cad.getCadTabs()).toHaveLength(1);
    expect(active().id).not.toBe(a.id); expect(store().entities.size).toBe(0); expect(cad.cadIsDirty()).toBe(false);
  });

  it('route detach restores legacy editor and reattach restores all CAD tabs and active history', () => {
    const legacy = store().entities; detach = cad.attachCadWorkspace(); line(); const a = active();
    cad.createCadDrawing(); const b = active(), map = store().entities; detach(); detach = undefined;
    expect(store().entities).toBe(legacy); detach = cad.attachCadWorkspace();
    expect(active()).toBe(b); expect(store().entities).toBe(map); expect(cad.getCadTabs()).toHaveLength(2);
    cad.switchCadDrawing(a.id); expect(store().undoStack).toHaveLength(1);
  });

  it('same geometry does not hide a session change after A to B to A', () => {
    detach = cad.attachCadWorkspace(); const a = active(), token = cad.getCadContextToken();
    cad.createCadDrawing(); cad.switchCadDrawing(a.id);
    expect(cad.getCadContextToken()).not.toBe(token);
    expect(cad.getCadContextToken()).toBe(cad.getCadContextToken());
  });

  it('keeps inactive layer-only changes dirty', () => {
    detach = cad.attachCadWorkspace(); const a = active(), map = store().entities;
    bindLayerDocument(map, { ...getLayerDocument(map), revision: 42 });
    cad.createCadDrawing(); expect(cad.cadTabIsDirty(a.id)).toBe(true); expect(cad.cadIsDirty()).toBe(false);
    expect(cad.closeCadDrawing(a.id)).toBe(false);
  });

  it('New Part reentry with a clean active scratch does not erase a dirty inactive drawing', () => {
    detach = cad.attachCadWorkspace(); line(); const a = active(), map = store().entities;
    cad.createCadDrawing(); const b = active(); detach(); detach = undefined;
    cad.openCadFromQuote('/upload'); detach = cad.attachCadWorkspace();
    expect(cad.getCadTabs()).toHaveLength(2); expect(active()).toBe(b);
    cad.switchCadDrawing(a.id); expect(store().entities).toBe(map); expect(store().undoStack).toHaveLength(1);
  });
});

describe('real workspace tab controls', () => {
  it('New opens a separate tab and selecting A restores its command controller and history', () => {
    render(<MemoryRouter><MiniCad /></MemoryRouter>); enter('CIRCLE'); enter('0,0'); enter('10');
    const a = screen.getByRole('tab'), name = a.textContent!, map = store().entities;
    fireEvent.click(screen.getByRole('button', { name: 'New drawing' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(store().entities.size).toBe(0); enter('LINE'); enter('10,10'); enter('30,10'); enter('');
    fireEvent.click(screen.getByRole('tab', { name })); expect(store().entities).toBe(map);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' })); expect(store().entities.size).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Redo' })); expect(store().entities).toEqual(map);
  });

  it('dirty close Cancel/Escape keeps the exact session, then Discard closes that tab only', () => {
    render(<MemoryRouter><MiniCad /></MemoryRouter>); enter('CIRCLE'); enter('0,0'); enter('10');
    const a = active(), map = store().entities, history = store().undoStack;
    fireEvent.click(screen.getByRole('button', { name: /Close drawing/ }));
    const dialog = screen.getByRole('dialog', { name: 'Đóng bản vẽ có thay đổi' });
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    fireEvent.keyDown(dialog, { key: 'Escape' }); expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(store().entities).toBe(map); expect(store().undoStack).toBe(history); expect(active()).toBe(a);
    fireEvent.click(screen.getByRole('button', { name: 'New drawing' })); const b = active();
    fireEvent.click(screen.getByRole('button', { name: `Close drawing ${a.drawingNumber}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(active()).toBe(b); expect(screen.getAllByRole('tab')).toHaveLength(1); expect(store().entities.size).toBe(0);
  });
});
