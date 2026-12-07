import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { save } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import * as cad from '../workspaceSession';
import { useCadFiles } from '../useCadFiles';

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.stubGlobal('crypto', webcrypto);
const fixture = readFileSync('../debug_output/cad-mvp/dxf-open-20261118/fixtures-verified/01-plate-100x60-hole-r10.dxf', 'utf8');
const store = () => useEditorStore.getState();
const files = new Map<string, string>();
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
let detach: () => void;
beforeEach(() => {
  store().reset(); cad.resetCadDrawing(); detach = cad.attachCadWorkspace();
  files.clear(); files.set('original.dxf', fixture);
  vi.mocked(save).mockReset().mockResolvedValue('managed.dxf');
  vi.mocked(invoke).mockReset().mockImplementation(async (command, args: any) => {
    if (command === 'read_dxf_file') return files.get(args.path)!;
    if (command === 'create_cad_selected_copy' || command === 'replace_cad_file') {
      files.set(args.path, args.content); return { path: args.path, content: args.content };
    }
    throw Error(`unexpected ${command}`);
  });
});
afterEach(() => { cleanup(); detach(); });

it('late rejected canceled read cannot overwrite a newer locked inventory or its error state', async () => {
  const oldRead = deferred<string>(); vi.mocked(invoke).mockReturnValueOnce(oldRead.promise);
  const { result } = renderHook(() => useCadFiles(vi.fn()));
  let old!: Promise<void>;
  act(() => { old = result.current.requestOpen('old.dxf'); });
  act(() => result.current.dismiss());
  await act(async () => { await result.current.requestOpen('original.dxf'); });
  const newer = result.current.pending, map = store().entities;
  await act(async () => { oldRead.reject(Error('old read failed')); await old; });
  expect(result.current.pending).toBe(newer); expect(result.current.error).toBe('');
  expect(result.current.locked()).toBe(true); expect(result.current.operation).toBe('open');
  expect(store().entities).toBe(map); expect(cad.getCadTabs()).toHaveLength(1);
});

it.each(['save', 'save-as'] as const)('late %s after A-B-A cannot mark the captured revision clean', async mode => {
  const { result } = renderHook(() => useCadFiles(vi.fn()));
  await act(async () => { await result.current.requestOpen('original.dxf'); });
  await act(async () => { await result.current.confirm(); });
  await act(async () => { await result.current.saveAs(); });
  const workspace = cad.getCadWorkspace();
  act(() => { ['CIRCLE', '150,150', '10'].forEach(workspace.controller.submit); workspace.controller.cancel(); });
  const source = workspace.source, baseline = workspace.baseline, map = store().entities;
  const undo = store().undoStack, redo = store().redoStack;
  const dispatched = deferred<void>(), release = deferred<void>();
  vi.mocked(save).mockResolvedValue('late-save-as.dxf');
  vi.mocked(invoke).mockImplementation(async (command, args: any) => {
    if (command === 'read_dxf_file') return files.get(args.path)!;
    dispatched.resolve(); await release.promise;
    files.set(args.path, args.content); return { path: args.path, content: args.content };
  });
  let operation!: Promise<unknown>;
  act(() => { operation = mode === 'save' ? result.current.save() : result.current.saveAs(); });
  await act(async () => { await dispatched.promise; });
  act(() => { cad.createCadDrawing(); cad.switchCadDrawing(workspace.id); });
  await act(async () => { release.resolve(); await operation; });
  expect(workspace.source).toBe(source); expect(workspace.baseline).toBe(baseline);
  expect(store().entities).toBe(map); expect(store().undoStack).toBe(undo); expect(store().redoStack).toBe(redo);
  expect(cad.cadIsDirty()).toBe(true); expect(cad.closeCadDrawing(workspace.id)).toBe(false);
  expect(result.current.error).toContain('session'); expect(result.current.locked()).toBe(false);
  // Disk dispatch completed; rejecting the stale receipt does not roll back these bytes.
  expect(files.get(mode === 'save' ? 'managed.dxf' : 'late-save-as.dxf')).not.toBe(fixture);
});

it.each(['corrupt-return', 'corrupt-disk', 'readback-reject', 'edit-undo-during-readback'] as const)(
  'managed Save %s retains source receipt, baseline and the live history', async fault => {
    const { result } = renderHook(() => useCadFiles(vi.fn()));
    await act(async () => { await result.current.requestOpen('original.dxf'); });
    await act(async () => { await result.current.confirm(); });
    await act(async () => { await result.current.saveAs(); });
    const workspace = cad.getCadWorkspace();
    act(() => { ['CIRCLE', '150,150', '10'].forEach(workspace.controller.submit); workspace.controller.cancel(); });
    const source = workspace.source, baseline = workspace.baseline, beforeMap = store().entities;
    let written = false, writtenContent = '';
    const readbackStarted = deferred<void>(), readbackRelease = deferred<void>();
    vi.mocked(invoke).mockImplementation(async (command, args: any) => {
      if (command === 'replace_cad_file') {
        written = true; writtenContent = args.content;
        files.set(args.path, fault === 'corrupt-disk' ? 'corrupt disk bytes' : args.content);
        return { path: args.path, content: fault === 'corrupt-return' ? 'corrupt return' : args.content };
      }
      if (command === 'read_dxf_file') {
        if (written && args.path === 'managed.dxf') {
          if (fault === 'readback-reject') throw Error('readback unavailable');
          if (fault === 'edit-undo-during-readback') { readbackStarted.resolve(); await readbackRelease.promise; }
        }
        return files.get(args.path)!;
      }
      throw Error(`unexpected ${command}`);
    });
    let operation!: Promise<unknown>;
    act(() => { operation = result.current.save(); });
    if (fault === 'edit-undo-during-readback') {
      await act(async () => { await readbackStarted.promise; });
      act(() => {
        ['CIRCLE', '250,250', '5'].forEach(workspace.controller.submit);
        workspace.controller.cancel(); workspace.controller.undo();
      });
    }
    const undo = store().undoStack, redo = store().redoStack, map = store().entities;
    await act(async () => { readbackRelease.resolve(); await operation; });
    expect(written).toBe(true); expect(writtenContent).not.toBe(fixture);
    expect(workspace.source).toBe(source); expect(workspace.baseline).toBe(baseline);
    expect(store().entities).toBe(map); expect(store().entities).toEqual(beforeMap);
    expect(store().undoStack).toBe(undo); expect(store().redoStack).toBe(redo);
    expect(cad.cadIsDirty()).toBe(true); expect(cad.closeCadDrawing(workspace.id)).toBe(false);
    expect(result.current.error).not.toBe(''); expect(result.current.locked()).toBe(false);
    if (fault === 'edit-undo-during-readback') expect(redo).toHaveLength(1);
  },
);
