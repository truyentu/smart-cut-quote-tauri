import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { act, cleanup, renderHook } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { open } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import * as cad from '../workspaceSession';
import { useCadFiles } from '../useCadFiles';
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }));
vi.stubGlobal('crypto', webcrypto);
const fixture = readFileSync('../debug_output/cad-mvp/dxf-open-20261118/fixtures-verified/01-plate-100x60-hole-r10.dxf', 'utf8');
const store = () => useEditorStore.getState();
const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { resolve, promise }; };
let detach: () => void;
beforeEach(() => {
  store().reset(); cad.resetCadDrawing(); detach = cad.attachCadWorkspace();
  vi.mocked(open).mockReset().mockResolvedValue('a.dxf');
  vi.mocked(invoke).mockReset().mockResolvedValue(fixture);
});
afterEach(() => { cleanup(); detach(); });

it('rejects a read that returns after A to B to A even when geometry is identical', async () => {
  const read = deferred<string>(); vi.mocked(invoke).mockReturnValueOnce(read.promise);
  const a = cad.getCadWorkspace(), map = store().entities, { result } = renderHook(() => useCadFiles(vi.fn()));
  let request!: Promise<void>; act(() => { request = result.current.requestOpen('a.dxf'); });
  act(() => { cad.createCadDrawing(); cad.switchCadDrawing(a.id); });
  await act(async () => { read.resolve(fixture); await request; });
  expect(result.current.pending).toBeNull(); expect(result.current.error).toMatch(/session đã thay đổi/);
  expect(store().entities).toBe(map); expect(cad.getCadTabs()).toHaveLength(2); expect(a.source).toBeNull();
});

it('rejects delayed source confirmation after ownership changes and never creates a tab', async () => {
  const { result } = renderHook(() => useCadFiles(vi.fn()));
  await act(async () => { await result.current.requestOpen('a.dxf'); });
  const check = deferred<string>(); vi.mocked(invoke).mockReturnValueOnce(check.promise);
  let request!: Promise<void>; act(() => { request = result.current.confirm(); });
  const a = cad.getCadWorkspace(); act(() => { cad.createCadDrawing(); cad.switchCadDrawing(a.id); });
  await act(async () => { check.resolve(fixture); await request; });
  expect(result.current.pending).toBeNull(); expect(a.source).toBeNull(); expect(cad.getCadTabs()).toHaveLength(2);
});

it('rejects edit then Undo during read even when the document fingerprint returns to its original value', async () => {
  const read = deferred<string>(); vi.mocked(invoke).mockReturnValueOnce(read.promise);
  const { result } = renderHook(() => useCadFiles(vi.fn())); let request!: Promise<void>;
  act(() => { request = result.current.requestOpen('a.dxf'); });
  act(() => { const s = cad.getCadWorkspace().controller; ['CIRCLE', '0,0', '5'].forEach(s.submit); s.undo(); });
  await act(async () => { read.resolve(fixture); await request; });
  expect(result.current.pending).toBeNull(); expect(result.current.error).toMatch(/session đã thay đổi/);
  expect(cad.getCadWorkspace().source).toBeNull(); expect(store().redoStack).toHaveLength(1);
});

it('Cancel releases the loading lock and a late old read cannot replace a newer inventory', async () => {
  const read = deferred<string>(); vi.mocked(invoke).mockReturnValueOnce(read.promise);
  const { result } = renderHook(() => useCadFiles(vi.fn())); let old!: Promise<void>;
  act(() => { old = result.current.requestOpen('old.dxf'); });
  act(() => { result.current.dismiss(); });
  expect(result.current.busy).toBe(false); expect(result.current.locked()).toBe(false);
  await act(async () => { await result.current.requestOpen('new.dxf'); });
  expect(result.current.pending?.path).toBe('new.dxf');
  await act(async () => { read.resolve(fixture); await old; });
  expect(result.current.pending?.path).toBe('new.dxf'); expect(result.current.locked()).toBe(true);
});

it('Cancel during the native picker prevents even the read when the picker returns later', async () => {
  const picker = deferred<string>(); vi.mocked(open).mockReturnValueOnce(picker.promise);
  const { result } = renderHook(() => useCadFiles(vi.fn())); let request!: Promise<void>;
  act(() => { request = result.current.requestOpen(); }); act(() => { result.current.dismiss(); });
  await act(async () => { picker.resolve('late.dxf'); await request; });
  expect(invoke).not.toHaveBeenCalled(); expect(result.current.pending).toBeNull(); expect(result.current.locked()).toBe(false);
});
