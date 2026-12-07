import {save} from '@tauri-apps/plugin-dialog';
import {webcrypto} from 'node:crypto';
import {act,cleanup,renderHook} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {invoke} from '@tauri-apps/api/core';
import {useEditorStore} from '../../../lib/dxf-editor/store';
import * as cad from '../workspaceSession';
import {useCadFiles} from '../useCadFiles';
vi.mock('@tauri-apps/plugin-dialog',()=>({open:vi.fn(),save:vi.fn()}));
vi.stubGlobal('crypto',webcrypto);
const store=()=>useEditorStore.getState();let detach:()=>void;
beforeEach(()=>{vi.mocked(save).mockReset().mockResolvedValue('copy.dxf');
  store().reset();cad.resetCadDrawing();detach=cad.attachCadWorkspace();
  ['CIRCLE','0,0','10'].forEach(cad.getCadWorkspace().controller.submit);
  const disk=new Map<string,string>();
  vi.mocked(invoke).mockReset().mockImplementation(async(command,args:any)=>{
    if(command==='create_cad_selected_copy'){disk.set('copy.dxf',args.content);return{path:'copy.dxf',content:args.content};}
    if(command==='read_dxf_file')return disk.get(args.path);
    throw Error('unexpected');
  });
});
afterEach(()=>{cleanup();detach();});

it('publishes a verified receipt bound to this document and closes only that exact exported snapshot',async()=>{
  const a=cad.getCadWorkspace(),map=store().entities,history=store().undoStack;
  const {result}=renderHook(()=>useCadFiles(vi.fn()));let receipt:Awaited<ReturnType<typeof result.current.exportCopy>>;
  await act(async()=>{receipt=await result.current.exportCopy();});
  expect(receipt!).toMatchObject({documentId:a.id,path:'copy.dxf'});
  expect(a.lastExport).toBe(receipt!);expect(store().entities).toBe(map);expect(store().undoStack).toBe(history);expect(cad.cadIsDirty()).toBe(true);
  expect(cad.closeCadDrawingAfterExport(a.id)).toBe(true);expect(cad.getCadWorkspace().id).not.toBe(a.id);expect(store().entities.size).toBe(0);
});

it('an older successful receipt cannot close newer work, including edit then Undo',async()=>{
  const a=cad.getCadWorkspace(),{result}=renderHook(()=>useCadFiles(vi.fn()));
  await act(async()=>{await result.current.exportCopy();});
  act(()=>{['CIRCLE','30,0','5'].forEach(a.controller.submit);a.controller.undo();});
  expect(cad.closeCadDrawingAfterExport(a.id)).toBe(false);expect(cad.getCadWorkspace()).toBe(a);
  expect(store().redoStack).toHaveLength(1);
});

it.each(['write','returned','disk','publish'] as const)('failed %s cannot publish a receipt or close the dirty drawing',async(mode)=>{
  const a=cad.getCadWorkspace(),map=store().entities,undo=store().undoStack,{result}=renderHook(()=>useCadFiles(vi.fn()));
  vi.mocked(invoke).mockImplementation(async(command,args:any)=>{
    if(command==='read_dxf_file')return 'corrupt';
    if(mode==='write')throw Error('write failed');if(mode==='publish')throw Error('target already exists');
    return{path:'failed-copy.dxf',content:mode==='returned'?'corrupt':args.content};
  });
  let receipt:unknown;await act(async()=>{receipt=await result.current.exportCopy();});
  expect(receipt).toBeNull();expect(result.current.error).not.toBe('');expect(a.lastExport).toBeNull();
  expect(cad.closeCadDrawingAfterExport(a.id)).toBe(false);expect(store().entities).toBe(map);expect(store().undoStack).toBe(undo);expect(cad.cadIsDirty()).toBe(true);
});

it('a delayed export of R never publishes or closes R+1',async()=>{
  const a=cad.getCadWorkspace(),{result}=renderHook(()=>useCadFiles(vi.fn()));let complete!:(value:unknown)=>void,content='';
  vi.mocked(invoke).mockImplementation(async(command,args:any)=>{
    if(command==='create_cad_selected_copy'){content=args.content;return new Promise(resolve=>{complete=resolve;});}
    return content;
  });
  let pending!:Promise<unknown>;act(()=>{pending=result.current.exportCopy();});
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,0));});
  act(()=>{['CIRCLE','30,0','5'].forEach(a.controller.submit);});
  const map=store().entities;
  await act(async()=>{complete({path:'copy.dxf',content});await pending;});
  expect(a.lastExport).toBeNull();expect(cad.closeCadDrawingAfterExport(a.id)).toBe(false);expect(store().entities).toBe(map);expect(store().entities.size).toBe(2);
});
