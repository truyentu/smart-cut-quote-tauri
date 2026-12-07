import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { open, save } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import * as cad from '../workspaceSession';
import { useCadFiles } from '../useCadFiles';

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.stubGlobal('crypto', webcrypto);

const fixture = readFileSync('../debug_output/cad-mvp/dxf-open-20261118/fixtures-verified/01-plate-100x60-hole-r10.dxf', 'utf8');
const files = new Map<string, string>();
const store = () => useEditorStore.getState();
let detach: () => void;

beforeEach(() => {
  files.clear(); files.set('original.dxf', fixture);
  store().reset(); cad.resetCadDrawing(); detach = cad.attachCadWorkspace();
  vi.mocked(open).mockReset(); vi.mocked(save).mockReset().mockResolvedValue('saved-as.dxf');
  vi.mocked(invoke).mockReset().mockImplementation(async (command, args: any) => {
    if (command === 'read_dxf_file') return files.get(args.path)!;
    if (command === 'create_cad_selected_copy' || command === 'replace_cad_file') { files.set(args.path, args.content); return { path: args.path, content: args.content }; }
    throw new Error(`unexpected command ${command}`);
  });
});
afterEach(() => { cleanup(); detach(); });

describe('managed DXF Save UI orchestration', () => {
  it('Save As commits a new path and Save then replaces that managed path', async () => {
    const { result } = renderHook(() => useCadFiles(vi.fn()));
    await act(async () => { await result.current.requestOpen('original.dxf'); });
    await act(async () => { await result.current.confirm(); });
    const workspace = cad.getCadWorkspace();
    workspace.controller.submit('CIRCLE'); workspace.controller.submit('150,150'); workspace.controller.submit('10');
    workspace.controller.cancel();
    expect(cad.cadIsDirty()).toBe(true);

    await act(async () => { await result.current.saveAs(); });
    expect(workspace.source?.path).toBe('saved-as.dxf');
    expect(workspace.source?.managed).toBe(true);
    expect(cad.cadIsDirty()).toBe(false);

    workspace.controller.submit('LINE'); workspace.controller.submit('200,200'); workspace.controller.submit('220,200');
    workspace.controller.cancel();
    expect(cad.cadIsDirty()).toBe(true);
    await act(async () => { await result.current.save(); });
    expect(files.has('saved-as.dxf')).toBe(true);
    expect(vi.mocked(invoke).mock.calls.some(([command]) => command === 'replace_cad_file')).toBe(true);
    expect(cad.cadIsDirty()).toBe(false);
    expect(cad.closeCadDrawing(workspace.id)).toBe(true);
  });

  it('Save As cancel and managed Save failure retain the old path and dirty revision', async () => {
    const { result } = renderHook(() => useCadFiles(vi.fn()));
    await act(async () => { await result.current.requestOpen('original.dxf'); });
    await act(async () => { await result.current.confirm(); });
    const workspace = cad.getCadWorkspace();
    workspace.controller.submit('LINE'); workspace.controller.submit('150,150'); workspace.controller.submit('180,150'); workspace.controller.cancel();
    const oldPath = workspace.source?.path;
    vi.mocked(save).mockResolvedValueOnce(null);
    await act(async () => { await result.current.saveAs(); });
    expect(workspace.source?.path).toBe(oldPath);
    expect(cad.cadIsDirty()).toBe(true);

    await act(async () => { await result.current.saveAs(); });
    expect(workspace.source?.managed).toBe(true);
    workspace.controller.submit('LINE'); workspace.controller.submit('200,200'); workspace.controller.submit('220,200'); workspace.controller.cancel();
    vi.mocked(invoke).mockImplementation(async (command, args: any) => {
      if (command === 'read_dxf_file') return files.get(args.path)!;
      if (command === 'replace_cad_file') throw new Error('disk full');
      throw new Error(`unexpected command ${command}`);
    });
    await act(async () => { await result.current.save(); });
    expect(workspace.source?.path).toBe('saved-as.dxf');
    expect(cad.cadIsDirty()).toBe(true);
    expect(result.current.error).toContain('disk full');
    expect(cad.closeCadDrawing(workspace.id)).toBe(false);
  });

  it('keeps a newer revision dirty and open when managed Save finishes late', async () => {
    const { result } = renderHook(() => useCadFiles(vi.fn()));
    await act(async () => { await result.current.requestOpen('original.dxf'); });
    await act(async () => { await result.current.confirm(); });
    await act(async () => { await result.current.saveAs(); });
    const workspace = cad.getCadWorkspace(), savedSource = workspace.source;
    workspace.controller.submit('CIRCLE'); workspace.controller.submit('150,150'); workspace.controller.submit('10');
    let signalWrite!: () => void, releaseWrite!: () => void;
    const startedWrite = new Promise<void>(resolve => { signalWrite = resolve; });
    const finishWrite = new Promise<void>(resolve => { releaseWrite = resolve; });
    vi.mocked(invoke).mockImplementation(async (command, args: any) => {
      if (command === 'read_dxf_file') return files.get(args.path)!;
      if (command === 'replace_cad_file') {
        signalWrite(); await finishWrite;
        files.set(args.path, args.content);
        return { path: args.path, content: args.content };
      }
      throw new Error(`unexpected command ${command}`);
    });
    await act(async () => {
      const saving = result.current.save();
      await startedWrite;
      workspace.controller.submit('CIRCLE'); workspace.controller.submit('200,200'); workspace.controller.submit('10');
      releaseWrite(); await saving;
    });
    expect(workspace.source).toBe(savedSource);
    expect(store().entities.size).toBe(7);
    expect(cad.cadIsDirty()).toBe(true);
    expect(cad.closeCadDrawing(workspace.id)).toBe(false);
    expect(result.current.error).toContain('đã thay đổi');
  });
});
