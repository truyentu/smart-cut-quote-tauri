import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { useEditorStore } from '../src/lib/dxf-editor/store';
import * as cad from '../src/components/mini-cad/workspaceSession';
import { useCadFiles } from '../src/components/mini-cad/useCadFiles';
import { bindLayerDocument, getLayerDocument } from '../src/components/mini-cad/layerDocument';
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock('../src/components/mini-cad/MiniCadCanvas', () => ({ MiniCadCanvas: () => <div aria-label="CAD canvas" /> }));
import MiniCad from '../src/pages/MiniCad';
vi.stubGlobal('crypto', webcrypto);

const plate = readFileSync('../debug_output/cad-mvp/dxf-destination-20261122/fixtures/four-types.dxf', 'utf8');
const s = () => useEditorStore.getState();
const active = () => cad.getCadWorkspace();
function deferred<T>() { let resolve!: (value:T)=>void, reject!: (reason:unknown)=>void; const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject}; }
let detach:(()=>void)|undefined, files:Map<string,string>;
function seed() {
  const c=active().controller;
  ['LINE','0,0','20,0',''].forEach(c.submit);
  ['CIRCLE','40,40','5'].forEach(c.submit); c.undo();
  s().setSelection([...s().entities.keys()]);s().setCamera({x:123,y:-45,zoom:2});
  expect(s().undoStack).toHaveLength(1);expect(s().redoStack).toHaveLength(1);
}
function snapshot() { return {workspace:active(),tabs:[...cad.getCadTabs()],entities:s().entities,selection:s().selectedIds,undo:s().undoStack,redo:s().redoStack,camera:s().camera,settings:s().settings,layers:getLayerDocument(s().entities),source:active().source,baseline:active().baseline,receipt:active().lastExport,dirty:cad.cadIsDirty()}; }
function retained(before:ReturnType<typeof snapshot>) {
  expect(active()).toBe(before.workspace);expect(cad.getCadTabs()).toEqual(before.tabs);
  for(const [key,value]of Object.entries({entities:before.entities,selectedIds:before.selection,undoStack:before.undo,redoStack:before.redo,camera:before.camera,settings:before.settings}))expect(s()[key as keyof ReturnType<typeof s>],key).toBe(value);
  expect(getLayerDocument(s().entities)).toBe(before.layers);expect(active().source).toBe(before.source);expect(active().baseline).toBe(before.baseline);expect(active().lastExport).toBe(before.receipt);expect(cad.cadIsDirty()).toBe(before.dirty);
  expect(files.get('source.dxf')).toBe(plate);
  expect(vi.mocked(invoke).mock.calls.filter(([cmd])=>String(cmd).startsWith('create_'))).toHaveLength(0);
}
function hook() { detach=cad.attachCadWorkspace();seed();const onOpen=vi.fn();return {...renderHook(()=>useCadFiles(onOpen)),onOpen}; }
function enter(text:string) {const input=screen.getByRole('textbox',{name:'CAD command'});fireEvent.change(input,{target:{value:text}});fireEvent.submit(input.closest('form')!);}
beforeEach(()=>{
  s().reset();cad.resetCadDrawing();files=new Map([['source.dxf',plate],['new.dxf',plate]]);
  vi.mocked(open).mockReset().mockResolvedValue('source.dxf');vi.mocked(save).mockReset().mockResolvedValue(null);
  vi.mocked(invoke).mockReset().mockImplementation(async(cmd,args:any)=>{if(cmd==='read_dxf_file')return files.get(args.path);throw Error('Unexpected '+cmd);});
});
afterEach(()=>{cleanup();detach?.();detach=undefined;});

describe('real Open hook with controlled async IO (not native race evidence)',()=>{
  it.each(['resolve','reject'] as const)('canceled picker %s cannot publish or read and releases for retry',async mode=>{
    const h=hook(),before=snapshot(),old=deferred<string|null>();vi.mocked(open).mockReturnValueOnce(old.promise);
    let job!:Promise<void>;act(()=>{job=h.result.current.requestOpen();});expect(h.result.current.locked()).toBe(true);
    act(()=>h.result.current.dismiss());retained(before);
    await act(async()=>{mode==='resolve'?old.resolve('source.dxf'):old.reject(Error('late picker'));await job;});
    expect(invoke).not.toHaveBeenCalled();expect(h.result.current.pending).toBeNull();expect(h.result.current.error).toBe('');expect(h.result.current.busy).toBe(false);retained(before);
    await act(async()=>h.result.current.requestOpen('source.dxf'));expect(h.result.current.pending?.path).toBe('source.dxf');
    act(()=>h.result.current.dismiss());retained(before);
  });
  it.each(['resolve','reject'] as const)('old read %s cannot unlock or replace newer pending request',async mode=>{
    const h=hook(),before=snapshot(),old=deferred<string>(),next=deferred<string>();
    vi.mocked(invoke).mockImplementation(async(cmd,args:any)=>{if(cmd==='read_dxf_file')return args.path==='source.dxf'?old.promise:next.promise;throw Error('Unexpected '+cmd);});
    let a!:Promise<void>,b!:Promise<void>;act(()=>{a=h.result.current.requestOpen('source.dxf');});act(()=>h.result.current.dismiss());act(()=>{b=h.result.current.requestOpen('new.dxf');});
    await act(async()=>{mode==='resolve'?old.resolve(plate):old.reject(Error('late read'));await a;});
    expect(h.result.current.busy).toBe(true);expect(h.result.current.locked()).toBe(true);expect(h.result.current.pending).toBeNull();expect(h.result.current.error).toBe('');retained(before);
    await act(async()=>{next.resolve(plate);await b;});expect(h.result.current.pending?.path).toBe('new.dxf');expect(h.result.current.busy).toBe(false);expect(h.result.current.locked()).toBe(true);
    act(()=>h.result.current.dismiss());retained(before);expect(h.onOpen).not.toHaveBeenCalled();
  });
  it.each(['picker','read','confirm'] as const)('A to B to A invalidates delayed %s even with identical restored Map',async stage=>{
    const h=hook(),before=snapshot(),gate=deferred<any>();let job!:Promise<void>;
    if(stage==='picker')vi.mocked(open).mockReturnValueOnce(gate.promise);
    if(stage==='read')vi.mocked(invoke).mockImplementationOnce(()=>gate.promise);
    if(stage==='confirm'){
      await act(async()=>h.result.current.requestOpen('source.dxf'));
      vi.mocked(invoke).mockImplementationOnce(()=>gate.promise);
      act(()=>{job=h.result.current.confirm();});
    }else act(()=>{job=h.result.current.requestOpen(stage==='picker'?undefined:'source.dxf');});
    act(()=>{cad.createCadDrawing();cad.switchCadDrawing(before.workspace.id);});
    expect(s().entities).toBe(before.entities);
    await act(async()=>{gate.resolve(stage==='picker'?'source.dxf':plate);await job;});
    expect(h.result.current.error).toMatch(/session/);expect(h.result.current.pending).toBeNull();expect(h.result.current.busy).toBe(false);expect(h.result.current.locked()).toBe(false);expect(h.onOpen).not.toHaveBeenCalled();
    expect(cad.getCadTabs()).toHaveLength(2);expect(active()).toBe(before.workspace);expect(s().entities).toBe(before.entities);expect(s().undoStack).toBe(before.undo);expect(s().redoStack).toBe(before.redo);expect(active().source).toBe(before.source);expect(active().baseline).toBe(before.baseline);
  });
  it.each(['entities','same-map-layer-revision'] as const)('delayed read refuses newer %s and retains that newer state',async mode=>{
    const h=hook(),gate=deferred<string>();vi.mocked(invoke).mockImplementationOnce(()=>gate.promise);let job!:Promise<void>;
    act(()=>{job=h.result.current.requestOpen('source.dxf');});
    act(()=>{if(mode==='entities'){['CIRCLE','80,80','3'].forEach(active().controller.submit);}else {const map=s().entities,doc=getLayerDocument(map);bindLayerDocument(map,{...doc,revision:doc.revision+1});}});
    const newer=snapshot();await act(async()=>{gate.resolve(plate);await job;});retained(newer);expect(h.result.current.error).toMatch(/session/);expect(h.result.current.pending).toBeNull();expect(h.onOpen).not.toHaveBeenCalled();
  });
  it.each(['read-reject','non-string','confirm-reject','confirm-conflict'] as const)('current %s preserves exact drawing and retry successfully opens independent clean source',async mode=>{
    const h=hook(),before=snapshot();
    if(mode==='read-reject')vi.mocked(invoke).mockRejectedValueOnce(Error('read denied'));
    if(mode==='non-string')vi.mocked(invoke).mockResolvedValueOnce(undefined);
    await act(async()=>h.result.current.requestOpen('source.dxf'));
    if(mode.startsWith('confirm')){expect(h.result.current.pending?.document).toBeTruthy();if(mode==='confirm-reject')vi.mocked(invoke).mockRejectedValueOnce(Error('confirm denied'));else files.set('source.dxf',plate+'\n');await act(async()=>h.result.current.confirm());files.set('source.dxf',plate);}
    expect(h.result.current.error).not.toBe('');expect(h.result.current.pending).toBeNull();expect(h.result.current.busy).toBe(false);expect(h.result.current.locked()).toBe(false);retained(before);
    await act(async()=>h.result.current.requestOpen('source.dxf'));expect(h.result.current.error).toBe('');await act(async()=>h.result.current.confirm());
    expect(h.onOpen).toHaveBeenCalledTimes(1);expect(cad.getCadTabs()).toHaveLength(2);expect(active().source?.path).toBe('source.dxf');expect(s().entities.size).toBe(4);expect(s().undoStack).toHaveLength(0);expect(s().redoStack).toHaveLength(0);expect(cad.cadIsDirty()).toBe(false);
    act(()=>cad.switchCadDrawing(before.workspace.id));retained({...before,tabs:[...cad.getCadTabs()]});
  });
  it.each(['resolve','reject'] as const)('dismiss during confirm suppresses late %s and preserves newer inventory',async mode=>{
    const h=hook(),before=snapshot();await act(async()=>h.result.current.requestOpen('source.dxf'));const old=deferred<string>();vi.mocked(invoke).mockImplementationOnce(()=>old.promise);let job!:Promise<void>;
    act(()=>{job=h.result.current.confirm();});act(()=>h.result.current.dismiss());await act(async()=>h.result.current.requestOpen('new.dxf'));
    await act(async()=>{mode==='resolve'?old.resolve(plate):old.reject(Error('late confirm'));await job;});
    expect(h.result.current.pending?.path).toBe('new.dxf');expect(h.result.current.locked()).toBe(true);expect(h.result.current.error).toBe('');expect(h.onOpen).not.toHaveBeenCalled();retained(before);act(()=>h.result.current.dismiss());
  });
  it.each(['read','confirm'] as const)('late %s after unmount cannot affect remounted workspace or new operation',async stage=>{
    const h=hook(),before=snapshot(),old=deferred<string>();let job!:Promise<void>;
    if(stage==='confirm')await act(async()=>h.result.current.requestOpen('source.dxf'));
    vi.mocked(invoke).mockImplementationOnce(()=>old.promise);act(()=>{job=stage==='read'?h.result.current.requestOpen('source.dxf'):h.result.current.confirm();});
    h.unmount();detach!();detach=undefined;detach=cad.attachCadWorkspace();const onOpen=vi.fn(),newHook=renderHook(()=>useCadFiles(onOpen));
    await act(async()=>newHook.result.current.requestOpen('new.dxf'));
    await act(async()=>{old.resolve(plate);await job;});
    expect(newHook.result.current.pending?.path).toBe('new.dxf');expect(newHook.result.current.locked()).toBe(true);expect(onOpen).not.toHaveBeenCalled();expect(h.onOpen).not.toHaveBeenCalled();retained(before);act(()=>newHook.result.current.dismiss());
  });
});

describe('real workspace controls with deferred native API mocks',()=>{
  it('blocks New/edit/Undo/precision while reading and Cancel Open restores ownership',async()=>{
    render(<MemoryRouter><MiniCad/></MemoryRouter>);enter('CIRCLE');enter('0,0');enter('10');enter('CIRCLE');enter('40,0');enter('5');enter('UNDO');
    const before=snapshot(),gate=deferred<string>();vi.mocked(invoke).mockImplementationOnce(()=>gate.promise);
    fireEvent.click(screen.getByRole('button',{name:'Open DXF'}));await screen.findByRole('button',{name:'Cancel DXF Open'});
    for(const key of ['n','l','Delete','F3','F8'])fireEvent.keyDown(window,{key});fireEvent.keyDown(window,{key:'z',ctrlKey:true});enter('NEW');enter('CIRCLE');enter('20,20');enter('2');
    retained(before);expect(active().controller.getSnapshot().tool).toBe('select');
    fireEvent.click(screen.getByRole('button',{name:'Cancel DXF Open'}));await act(async()=>gate.resolve(plate));
    await waitFor(()=>expect(screen.queryByRole('button',{name:'Cancel DXF Open'})).not.toBeInTheDocument());expect(screen.queryByRole('dialog',{name:'DXF inventory'})).not.toBeInTheDocument();retained(before);
    // fireEvent bypasses native inert and can inject an input draft; it must not commit.
    expect(active().controller.getSnapshot().inputText).toBe('2');
    fireEvent.click(screen.getByRole('button',{name:'Undo'}));retained(before);
    expect(active().controller.getSnapshot().inputText).toBe('');
    fireEvent.click(screen.getByRole('button',{name:'Redo'}));expect(s().entities.size).toBe(2);fireEvent.click(screen.getByRole('button',{name:'Undo'}));expect(s().entities).toEqual(before.entities);
  });
  it.each(['picker-error','write-error','newer-revision'] as const)('export-and-close %s keeps dirty tab/source/history and never publishes receipt',async mode=>{
    render(<MemoryRouter><MiniCad/></MemoryRouter>);enter('CIRCLE');enter('0,0');enter('10');const original=snapshot();
    fireEvent.click(screen.getByRole('button',{name:/Close drawing/}));
    if(mode==='picker-error')vi.mocked(save).mockRejectedValueOnce(Error('picker failed'));
    else vi.mocked(save).mockResolvedValueOnce('copy.dxf');
    const gate=deferred<any>();if(mode!=='picker-error')vi.mocked(invoke).mockImplementationOnce(()=>gate.promise);
    fireEvent.click(screen.getByRole('button',{name:'Export copy & close'}));
    if(mode!=='picker-error')await waitFor(()=>expect(invoke).toHaveBeenCalledWith('create_cad_selected_copy',expect.anything()));
    if(mode==='newer-revision'){
      // External revision injection bypasses blocked controls to stress the final guard.
      act(()=>{['CIRCLE','40,0','3'].forEach(active().controller.submit);});
      const createArgs:any=vi.mocked(invoke).mock.calls.find(([cmd])=>cmd==='create_cad_selected_copy')![1];files.set('copy.dxf',createArgs.content);
      await act(async()=>gate.resolve({path:'copy.dxf',content:createArgs.content}));
    }else if(mode==='write-error')await act(async()=>gate.reject(Error('write denied')));
    await waitFor(()=>expect(screen.getByRole('alert')).toBeInTheDocument());expect(screen.getByRole('dialog')).toBeInTheDocument();expect(cad.getCadTabs()).toHaveLength(1);expect(active()).toBe(original.workspace);expect(active().source).toBe(original.source);expect(active().baseline).toBe(original.baseline);expect(active().lastExport).toBeNull();expect(cad.cadIsDirty()).toBe(true);
    if(mode!=='newer-revision'){expect(s().entities).toBe(original.entities);expect(s().undoStack).toBe(original.undo);}else {expect(s().entities.size).toBe(2);expect(s().undoStack).toHaveLength(2);expect(files.has('copy.dxf')).toBe(true);}
    expect(files.get('source.dxf')).toBe(plate);fireEvent.click(screen.getByRole('button',{name:'Cancel',exact:true}));expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(cad.getCadTabs()).toHaveLength(1);
  });
});
