import { readFileSync } from 'node:fs';
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { useQuoteStore } from '../../../stores/quoteStore';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { attachCadWorkspace, getCadWorkspace, resetCadDrawing } from '../workspaceSession';
import EditInCadButton from '../EditInCadButton';
import FileListGrid from '../../FileList/FileListGrid';
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }));
vi.mock('../MiniCadCanvas', () => ({ MiniCadCanvas: () => <div aria-label="CAD canvas" /> }));
vi.mock('../../../services/dxfParserService', () => ({ parseDxfFile: async () => ({ entities: [] }) }));
import MiniCad from '../../../pages/MiniCad';
const plate = readFileSync('../debug_output/cad-mvp/dxf-open-20261118/fixtures-verified/01-plate-100x60-hole-r10.dxf','utf8');
let files: Map<string,string>;
const quote=()=>useQuoteStore.getState(), store=()=>useEditorStore.getState();
function Origin(){const location=useLocation();return <><EditInCadButton fileId="target" origin="/upload"/><output data-testid="return">{JSON.stringify(location.state)}</output></>;}
function start(){render(<MemoryRouter initialEntries={['/upload']}><Routes><Route path="/upload" element={<Origin/>}/><Route path="/cad" element={<MiniCad/>}/></Routes></MemoryRouter>);fireEvent.click(screen.getByRole('button',{name:'Edit in Mini CAD'}));}
function enter(text:string){const input=screen.getByRole('textbox',{name:'CAD command'});fireEvent.change(input,{target:{value:text}});fireEvent.submit(input.closest('form')!);}
async function load(){start();await screen.findByRole('dialog',{name:'DXF inventory'});fireEvent.click(screen.getByRole('button',{name:/^(Mở bản vẽ|Bỏ thay đổi và mở)$/}));await waitFor(()=>expect(store().entities.size).toBe(5));}
beforeEach(()=>{quote().resetQuote();resetCadDrawing();quote().addFiles([{id:'target',name:'Plate.dxf',path:'source.dxf',size:plate.length,quantity:7,operations:['Bend'],status:'ok'}]);files=new Map([['source.dxf',plate],['other.dxf',plate]]);vi.mocked(invoke).mockReset().mockImplementation(async(cmd,args:any)=>{if(cmd==='read_dxf_file')return files.get(args.path);if(cmd==='create_cad_part_copy'){files.set('copy.dxf',args.content);return{path:'copy.dxf',content:args.content};}throw Error('unexpected');});vi.mocked(open).mockReset().mockResolvedValue('other.dxf');});
afterEach(cleanup);
describe('quote row → inventory → Mini CAD → verified Apply → origin',()=>{
  it('opens the quote handoff under StrictMode effect replay without leaving a stale loading lock',async()=>{
    render(<StrictMode><MemoryRouter initialEntries={['/upload']}><Routes><Route path="/upload" element={<Origin/>}/><Route path="/cad" element={<MiniCad/>}/></Routes></MemoryRouter></StrictMode>);
    fireEvent.click(screen.getByRole('button',{name:'Edit in Mini CAD'}));
    await screen.findByRole('dialog',{name:'DXF inventory'});
    expect(open).not.toHaveBeenCalled();
    expect(vi.mocked(invoke).mock.calls.filter(([cmd])=>cmd==='read_dxf_file')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button',{name:'Mở bản vẽ'}));
    await waitFor(()=>expect(getCadWorkspace().editTarget?.fileId).toBe('target'));
    expect(store().entities.size).toBe(5);
    expect(screen.queryByRole('button',{name:'Cancel DXF Open'})).not.toBeInTheDocument();
    enter('ALL');enter('MOVE');enter('0,0');enter('@10,20');
    fireEvent.click(screen.getByRole('button',{name:'Kiểm tra thay đổi'}));
    fireEvent.click(screen.getByRole('button',{name:'Apply vào báo giá'}));
    await screen.findByRole('button',{name:'Edit in Mini CAD'});
    expect(quote().files[0]).toMatchObject({id:'target',quantity:7,operations:['Bend'],path:'copy.dxf',editVersion:1});
  });
  it('loads selected source without picker; reviews Apply and returns stable updated row with settings',async()=>{
    await load();expect(open).not.toHaveBeenCalled();expect(screen.getByText(/Plate.dxf/)).toBeInTheDocument();
    enter('ALL');enter('MOVE');enter('0,0');enter('@10,20');
    fireEvent.click(screen.getByRole('button',{name:'Kiểm tra thay đổi'}));
    expect(screen.getByRole('dialog',{name:'Apply vào báo giá'})).toHaveTextContent('Plate.dxf');
    fireEvent.click(screen.getByRole('button',{name:'Apply vào báo giá'}));
    await screen.findByRole('button',{name:'Edit in Mini CAD'});
    expect(screen.getByTestId('return')).toHaveTextContent('cadUpdatedIds');expect(screen.getByTestId('return')).toHaveTextContent('target');
    expect(quote().files[0]).toMatchObject({id:'target',path:'copy.dxf',quantity:7,operations:['Bend'],editVersion:1});expect(files.get('source.dxf')).toBe(plate);
  });
  it('keeps a dirty CAD drawing/context until explicit load confirmation; inventory cancel changes neither',async()=>{
    const detach=attachCadWorkspace();getCadWorkspace().controller.submit('CIRCLE');getCadWorkspace().controller.submit('0,0');getCadWorkspace().controller.submit('10');const document=store().entities,history=store().undoStack;detach();
    start();await screen.findByRole('dialog',{name:'DXF inventory'});expect(store().entities).toBe(document);
    fireEvent.click(screen.getByRole('button',{name:'Giữ bản vẽ hiện tại'}));expect(store().entities).toBe(document);expect(store().undoStack).toBe(history);expect(getCadWorkspace().editTarget).toBeNull();expect(quote().files[0].path).toBe('source.dxf');
  });
  it('Back returns original selected row and reentry resumes edits and history without reloading',async()=>{
    await load();enter('ALL');enter('MOVE');enter('0,0');enter('@2,3');const document=store().entities,history=store().undoStack;
    fireEvent.click(screen.getByRole('button',{name:'Quay về báo giá'}));expect(screen.getByTestId('return')).toHaveTextContent('target');
    fireEvent.click(screen.getByRole('button',{name:'Edit in Mini CAD'}));
    await screen.findByRole('button',{name:'Kiểm tra thay đổi'});expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(store().entities).toBe(document);expect(store().undoStack).toBe(history);
  });
  it('standalone Open clears Apply ownership only on confirmation',async()=>{
    await load();enter('OPEN');await screen.findByRole('dialog',{name:'DXF inventory'});expect(getCadWorkspace().editTarget?.fileId).toBe('target');
    fireEvent.click(screen.getByRole('button',{name:'Mở bản vẽ'}));await waitFor(()=>expect(getCadWorkspace().source?.path).toBe('other.dxf'));
    expect(getCadWorkspace().editTarget).toBeNull();expect(screen.queryByRole('button',{name:'Kiểm tra thay đổi'})).not.toBeInTheDocument();
  });
  it('failed Apply preserves quote/source/document/history and shows error for retry',async()=>{
    await load();enter('ALL');enter('MOVE');enter('0,0');enter('@1,2');const document=store().entities,history=store().undoStack;
    fireEvent.click(screen.getByRole('button',{name:'Kiểm tra thay đổi'}));vi.mocked(invoke).mockRejectedValueOnce(Error('disk full'));
    fireEvent.click(screen.getByRole('button',{name:'Apply vào báo giá'}));await screen.findByText('disk full');
    expect(quote().files[0].path).toBe('source.dxf');expect(store().entities).toBe(document);expect(store().undoStack).toBe(history);
  });
  it('late successful write after route unmount cannot publish into quote',async()=>{
    await load();enter('ALL');enter('MOVE');enter('0,0');enter('@1,2');fireEvent.click(screen.getByRole('button',{name:'Kiểm tra thay đổi'}));
    let complete!:()=>void;vi.mocked(invoke).mockImplementationOnce(async()=>plate).mockImplementationOnce((_cmd,args:any)=>new Promise(r=>{complete=()=>{files.set('copy.dxf',args.content);r({path:'copy.dxf',content:args.content});};}));
    fireEvent.click(screen.getByRole('button',{name:'Apply vào báo giá'}));await waitFor(()=>expect(complete).toBeTypeOf('function'));cleanup();
    await act(async()=>complete());expect(quote().files[0].path).toBe('source.dxf');
  });
  it('actual Upload row exposes Mini CAD as the sole CAD editor without legacy Healing and opens the selected source',async()=>{
    render(<MemoryRouter initialEntries={['/upload']}><Routes><Route path="/upload" element={<FileListGrid/>}/><Route path="/cad" element={<MiniCad/>}/></Routes></MemoryRouter>);
    expect(screen.queryByRole('button',{name:'DXF Healing (legacy)'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Edit in Mini CAD'}));
    await screen.findByRole('dialog',{name:'DXF inventory'});expect(invoke).toHaveBeenCalledWith('read_dxf_file',{path:'source.dxf'});
  });
  it('can review, cancel, leave, resume the same edit and Apply with the new handoff',async()=>{
    await load();enter('ALL');enter('MOVE');enter('0,0');enter('@3,4');
    fireEvent.click(screen.getByRole('button',{name:'Kiểm tra thay đổi'}));
    fireEvent.click(screen.getByRole('button',{name:'Tiếp tục chỉnh sửa'}));
    fireEvent.click(screen.getByRole('button',{name:'Quay về báo giá'}));
    fireEvent.click(screen.getByRole('button',{name:'Edit in Mini CAD'}));
    fireEvent.click(await screen.findByRole('button',{name:'Kiểm tra thay đổi'}));
    fireEvent.click(screen.getByRole('button',{name:'Apply vào báo giá'}));
    await screen.findByRole('button',{name:'Edit in Mini CAD'});
    expect(quote().files[0].path).toBe('copy.dxf');
  });
});
