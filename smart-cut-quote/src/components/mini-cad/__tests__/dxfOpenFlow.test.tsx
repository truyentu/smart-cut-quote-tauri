import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { useQuoteStore } from '../../../stores/quoteStore';
import { getCadWorkspace, resetCadDrawing, cadIsDirty } from '../workspaceSession';
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock('../MiniCadCanvas', () => ({ MiniCadCanvas: () => <div aria-label="CAD canvas" /> }));
import MiniCad from '../../../pages/MiniCad';
vi.stubGlobal('crypto', webcrypto);
const plate = readFileSync('../debug_output/cad-mvp/dxf-open-20261118/fixtures-verified/01-plate-100x60-hole-r10.dxf', 'utf8');
const textFile = readFileSync('../debug_output/cad-mvp/dxf-open-20261118/fixtures-verified/04-plate-with-text.dxf', 'utf8');
let files: Map<string, string>;
const store = () => useEditorStore.getState();
function enter(text: string) { const input = screen.getByRole('textbox', { name: 'CAD command' }); fireEvent.change(input, { target: { value: text } }); fireEvent.submit(input.closest('form')!); }
const mount = () => render(<MemoryRouter><MiniCad /></MemoryRouter>);
async function openPlate() { fireEvent.click(screen.getByRole('button', { name: 'Open DXF' })); await screen.findByRole('dialog', { name: 'DXF inventory' }); fireEvent.click(screen.getByRole('button', { name: 'Mở bản vẽ' })); await waitFor(() => expect(store().entities.size).toBe(5)); }
beforeEach(() => {
  vi.mocked(save).mockReset().mockResolvedValue('copy.dxf'); store().reset(); resetCadDrawing(); vi.mocked(open).mockReset().mockResolvedValue('original.dxf'); files = new Map([['original.dxf', plate], ['text.dxf', textFile]]);
  vi.mocked(invoke).mockReset().mockImplementation(async (cmd, args: any) => {
    if (cmd === 'read_dxf_file') return files.get(args.path);
    if (cmd === 'create_cad_selected_copy') { files.set('copy.dxf', args.content); return { path: 'copy.dxf', content: args.content }; }
    throw new Error('unexpected command');
  });
});
afterEach(cleanup);
describe('Mini CAD Open → edit → Export copy → explicit Reopen', () => {
  it('confirms inventory, establishes clean source/history and follows source layer color for new geometry', async () => {
    mount(); await openPlate(); expect(cadIsDirty()).toBe(false); expect(store().undoStack).toHaveLength(0);
    expect(screen.getByRole('tab')).toHaveTextContent('original.dxf');
    enter('CIRCLE'); enter('200,30'); enter('5'); expect(store().getEntitiesArray()[5].color).toBe('#ffffff'); expect(cadIsDirty()).toBe(true);
    enter('UNDO'); expect(cadIsDirty()).toBe(false); enter('REDO'); expect(cadIsDirty()).toBe(true);
  });
  it('exports edited copy without replacing source/baseline; reopens in an independent clean tab', async () => {
    mount(); await openPlate(); enter('ALL'); enter('MOVE'); enter('0,0'); enter('@10,20');
    const doc = store().entities, history = store().undoStack, source = getCadWorkspace().source;
    enter('EXPORTCOPY'); await screen.findByRole('button', { name: 'Mở lại bản copy' });
    expect(store().entities).toBe(doc); expect(store().undoStack).toBe(history); expect(getCadWorkspace().source).toBe(source); expect(cadIsDirty()).toBe(true);
    expect(files.get('original.dxf')).toBe(plate);
    fireEvent.click(screen.getByRole('button', { name: 'Mở lại bản copy' })); await screen.findByRole('dialog', { name: 'DXF inventory' });
    expect(store().entities).toBe(doc); fireEvent.click(screen.getByRole('button', { name: 'Mở bản vẽ' }));
    await waitFor(() => expect(getCadWorkspace().source?.path).toBe('copy.dxf'));
    expect(store().getEntitiesArray()[4]).toMatchObject({ center: { x: 60, y: 50 }, radius: 10 }); expect(cadIsDirty()).toBe(false); expect(store().undoStack).toHaveLength(0);
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(useQuoteStore.getState().files).toHaveLength(0);
  });
  it('retains document/history on picker cancel, rejected inventory and dirty replacement cancel', async () => {
    mount(); enter('CIRCLE'); enter('0,0'); enter('10'); const doc = store().entities, history = store().undoStack;
    vi.mocked(open).mockResolvedValueOnce(null); enter('OPEN'); await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    vi.mocked(open).mockResolvedValueOnce('text.dxf'); fireEvent.click(screen.getByRole('button', { name: 'Open DXF' }));
    const dialog = await screen.findByRole('dialog', { name: 'DXF inventory' }); expect(dialog).toHaveTextContent('TEXT'); expect(screen.queryByRole('button', { name: 'Bỏ thay đổi và mở' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Giữ bản vẽ hiện tại' }));
    enter('OPEN'); await screen.findByRole('dialog', { name: 'DXF inventory' }); fireEvent.click(screen.getByRole('button', { name: 'Giữ bản vẽ hiện tại' }));
    expect(store().entities).toBe(doc); expect(store().undoStack).toBe(history);
  });
  it.each(['qualified', 'malformed', 'truncated'])('Escape dismisses %s inventory without changing the dirty source session', async mode => {
    mount(); await openPlate();
    await act(async () => { await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); });
    enter('ALL'); enter('MOVE'); enter('0,0'); enter('@10,20');
    enter('MOVE'); enter('0,0'); enter('@0,30'); enter('UNDO');
    const workspace = getCadWorkspace();
    const before = {
      entities: store().entities, selection: store().selectedIds,
      undo: store().undoStack, redo: store().redoStack,
      source: workspace.source, baseline: workspace.baseline, camera: store().camera,
    };
    expect(before.selection.size).toBe(5); expect(before.undo).toHaveLength(1); expect(before.redo).toHaveLength(1); expect(cadIsDirty()).toBe(true);
    const content = mode === 'malformed' ? plate.replace(/EOF\r?\n$/, '') : mode === 'truncated' ? plate.replace(/0\r?\nENDSEC\r?\n0\r?\nEOF\r?\n$/, '') : plate;
    files.set('candidate.dxf', content); vi.mocked(open).mockResolvedValueOnce('candidate.dxf');
    fireEvent.click(screen.getByRole('button', { name: 'Open DXF' }));
    const dialog = await screen.findByRole('dialog', { name: 'DXF inventory' });
    if (mode !== 'qualified') expect(dialog).toHaveTextContent(/DXF framing/);
    const keep = screen.getByRole('button', { name: 'Giữ bản vẽ hiện tại' });
    await waitFor(() => expect(keep).toHaveFocus());
    fireEvent.keyDown(keep, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'DXF inventory' })).not.toBeInTheDocument();
    expect(store().selectedIds).toBe(before.selection);
    expect(store().entities).toBe(before.entities); expect(store().undoStack).toBe(before.undo); expect(store().redoStack).toBe(before.redo);
    expect(workspace.source).toBe(before.source); expect(workspace.baseline).toBe(before.baseline); expect(store().camera).toBe(before.camera); expect(cadIsDirty()).toBe(true);
  });
  it('blocks editing during pending load; late response after unmount never replaces restored legacy state', async () => {
    let finish!: (path: string) => void; vi.mocked(open).mockImplementationOnce(() => new Promise(r => { finish = r; }));
    const legacy = store().entities, view = mount(); enter('OPEN'); enter('CIRCLE'); enter('0,0'); enter('10'); expect(store().entities.size).toBe(0);
    view.unmount(); await act(async () => { finish('original.dxf'); }); expect(store().entities).toBe(legacy);
  });
  it('retains source session/history over route detach and rejects source conflict without replacement', async () => {
    const view = mount(); await openPlate(); enter('ALL'); enter('MOVE'); enter('0,0'); enter('@1,2'); const doc = store().entities, history = store().undoStack;
    view.unmount(); mount(); expect(store().entities).toBe(doc); expect(store().undoStack).toBe(history);
    files.set('original.dxf', plate + '\n'); enter('EXPORTCOPY'); await screen.findByRole('alert'); expect(invoke).not.toHaveBeenCalledWith('create_cad_selected_copy', expect.anything());
    expect(store().entities).toBe(doc); expect(store().undoStack).toBe(history);
  });
});
