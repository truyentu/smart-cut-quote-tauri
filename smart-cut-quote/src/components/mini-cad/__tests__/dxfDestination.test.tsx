import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { save } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import * as cad from '../workspaceSession';
import { inspectDxf } from '../dxfDocument';
import { nativeDxfIO, sha256 } from '../dxfFileSession';
import { bindLayerDocument, getLayerDocument } from '../layerDocument';
import { useCadFiles } from '../useCadFiles';
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));
vi.stubGlobal('crypto', webcrypto);
const plate = readFileSync('../debug_output/cad-mvp/dxf-open-20261118/fixtures-verified/01-plate-100x60-hole-r10.dxf', 'utf8');
const store = () => useEditorStore.getState();
const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { resolve, promise }; };
let detach: () => void, disk: Map<string,string>;
beforeEach(async () => {
  store().reset(); cad.resetCadDrawing(); detach = cad.attachCadWorkspace();
  cad.openCadSource({ path: 'C:/source.dxf', sha256: await sha256(plate), document: inspectDxf(plate).document! });
  ['CIRCLE', '200,30', '5'].forEach(cad.getCadWorkspace().controller.submit);
  disk = new Map([['C:/source.dxf', plate]]);
  vi.mocked(save).mockReset().mockResolvedValue('C:/selected-copy.dxf');
  vi.mocked(invoke).mockReset().mockImplementation(async (command, args: any) => {
    if (command === 'read_dxf_file') return disk.get(args.path);
    if (command === 'create_cad_selected_copy') {
      if (disk.has(args.path)) throw Error('target already exists');
      disk.set(args.path, args.content); return { path: args.path, content: args.content };
    }
    if (command === 'create_cad_part_copy') return { path: 'managed.dxf', content: args.content };
    throw Error('unexpected command');
  });
});
afterEach(() => { cleanup(); detach(); });

it('selects and verifies a new DXF copy without changing source, baseline or history', async () => {
  const a=cad.getCadWorkspace(), map=store().entities, undo=store().undoStack, baseline=a.baseline, source=a.source;
  const { result }=renderHook(()=>useCadFiles(vi.fn())); let receipt:unknown;
  await act(async()=>{receipt=await result.current.exportCopy();});
  expect(save).toHaveBeenCalledWith(expect.objectContaining({defaultPath:'C:/source-copy.dxf',filters:[{name:'ASCII DXF',extensions:['dxf']}]}));
  expect(invoke).toHaveBeenCalledWith('create_cad_selected_copy',expect.objectContaining({path:'C:/selected-copy.dxf',requestId:expect.any(String),content:expect.any(String)}));
  expect(invoke).not.toHaveBeenCalledWith('create_cad_part_copy',expect.anything());
  expect(invoke).toHaveBeenCalledWith('read_dxf_file',{path:'C:/selected-copy.dxf'});
  expect(receipt).toMatchObject({documentId:a.id,path:'C:/selected-copy.dxf'}); expect(a.lastExport).toBe(receipt);
  expect(inspectDxf(disk.get('C:/selected-copy.dxf')!).document?.entities).toHaveLength(6);
  expect(disk.get('C:/source.dxf')).toBe(plate);expect(a.source).toBe(source);expect(a.baseline).toBe(baseline);
  expect(store().entities).toBe(map);expect(store().undoStack).toBe(undo);expect(cad.cadIsDirty()).toBe(true);
});

it('Cancel does no native IO and retains even the previous verified receipt',async()=>{
  const a=cad.getCadWorkspace(),{result}=renderHook(()=>useCadFiles(vi.fn()));
  await act(async()=>{await result.current.exportCopy();});
  const receipt=a.lastExport,map=store().entities,undo=store().undoStack,redo=store().redoStack,source=a.source,baseline=a.baseline;
  vi.mocked(save).mockResolvedValueOnce(null);vi.mocked(invoke).mockClear();let value:unknown;
  await act(async()=>{value=await result.current.exportCopy();});
  expect(value).toBeNull();expect(invoke).not.toHaveBeenCalled();expect(a.lastExport).toBe(receipt);
  expect(store().entities).toBe(map);expect(store().undoStack).toBe(undo);expect(store().redoStack).toBe(redo);expect(a.source).toBe(source);expect(a.baseline).toBe(baseline);
  expect(result.current.busy).toBe(false);expect(result.current.locked()).toBe(false);expect(cad.cadIsDirty()).toBe(true);
});

it.each(['map','tabs','layers','unmount'] as const)('rejects delayed picker after %s change before any native IO',async mode=>{
  const picker=deferred<string>();vi.mocked(save).mockReturnValueOnce(picker.promise);
  const a=cad.getCadWorkspace(),{result,unmount}=renderHook(()=>useCadFiles(vi.fn()));let pending!:Promise<unknown>;
  act(()=>{pending=result.current.exportCopy();});
  act(()=>{
    if(mode==='map'){['CIRCLE','300,0','5'].forEach(a.controller.submit);a.controller.undo();}
    if(mode==='tabs'){cad.createCadDrawing();cad.switchCadDrawing(a.id);}
    if(mode==='layers'){const map=store().entities;bindLayerDocument(map,{...getLayerDocument(map),revision:99});}
    if(mode==='unmount')unmount();
  });
  await act(async()=>{picker.resolve('C:/late.dxf');await pending;});
  expect(invoke).not.toHaveBeenCalled();expect(a.lastExport).toBeNull();
  if(mode!=='unmount')expect(result.current.error).not.toBe('');
});

it.each(['existing','source','write','readback'] as const)('failed %s keeps dirty document open without a receipt',async mode=>{
  const a=cad.getCadWorkspace(),map=store().entities,undo=store().undoStack,{result}=renderHook(()=>useCadFiles(vi.fn()));
  if(mode==='existing')disk.set('C:/selected-copy.dxf','old target');
  if(mode==='source')disk.set('C:/source.dxf',plate+'\n');
  if(mode==='write')vi.mocked(invoke).mockImplementation(async command=>{if(command==='read_dxf_file')return plate;throw Error('write failed');});
  if(mode==='readback')vi.mocked(invoke).mockImplementation(async(command,args:any)=>{if(command==='create_cad_selected_copy')return{path:args.path,content:args.content};return args.path==='C:/source.dxf'?plate:'corrupt';});
  await act(async()=>{expect(await result.current.exportCopy()).toBeNull();});
  expect(save).toHaveBeenCalledTimes(1);
  if(mode!=='source')expect(invoke).toHaveBeenCalledWith('create_cad_selected_copy',expect.anything());
  expect(a.lastExport).toBeNull();expect(result.current.error).not.toBe('');expect(cad.closeCadDrawingAfterExport(a.id)).toBe(false);
  expect(store().entities).toBe(map);expect(store().undoStack).toBe(undo);expect(cad.cadIsDirty()).toBe(true);
  if(mode==='existing')expect(disk.get('C:/selected-copy.dxf')).toBe('old target');
  if(mode==='source')expect(invoke).not.toHaveBeenCalledWith('create_cad_selected_copy',expect.anything());
});

it('managed quote-copy API continues to use its managed command without a picker',async()=>{
  await nativeDxfIO.create('id','managed bytes');expect(invoke).toHaveBeenCalledWith('create_cad_part_copy',{requestId:'id',content:'managed bytes'});expect(save).not.toHaveBeenCalled();
});
