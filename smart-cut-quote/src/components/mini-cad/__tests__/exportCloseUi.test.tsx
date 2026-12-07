import {save} from '@tauri-apps/plugin-dialog';
import {webcrypto} from 'node:crypto';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {invoke} from '@tauri-apps/api/core';
import {useEditorStore} from '../../../lib/dxf-editor/store';
import {getCadWorkspace,resetCadDrawing} from '../workspaceSession';
vi.mock('../MiniCadCanvas',()=>({MiniCadCanvas:()=> <div aria-label="CAD canvas"/>}));
import MiniCad from '../../../pages/MiniCad';
vi.mock('@tauri-apps/plugin-dialog',()=>({open:vi.fn(),save:vi.fn()}));
vi.stubGlobal('crypto',webcrypto);
const store=()=>useEditorStore.getState();
function enter(text:string){const input=screen.getByRole('textbox',{name:'CAD command'});fireEvent.change(input,{target:{value:text}});fireEvent.submit(input.closest('form')!);}
function circle(x=0){['CIRCLE',`${x},0`,'10'].forEach(enter);}
beforeEach(()=>{vi.mocked(save).mockReset().mockResolvedValue('copy.dxf');
  store().reset();resetCadDrawing();let content='';
  vi.mocked(invoke).mockReset().mockImplementation(async(command,args:any)=>{if(command==='create_cad_selected_copy'){content=args.content;return{path:'copy.dxf',content};}return content;});
  render(<MemoryRouter><MiniCad/></MemoryRouter>);
});afterEach(cleanup);

it('exports and closes the named inactive tab while retaining its neighbor exactly',async()=>{
  circle();const a=getCadWorkspace();fireEvent.click(screen.getByRole('button',{name:'New drawing'}));circle(50);
  const b=getCadWorkspace(),map=store().entities,history=store().undoStack;
  fireEvent.click(screen.getByRole('button',{name:`Close drawing ${a.drawingNumber}`}));
  fireEvent.click(screen.getByRole('button',{name:'Export copy & close'}));
  await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(getCadWorkspace()).toBe(b);expect(store().entities).toBe(map);expect(store().undoStack).toBe(history);expect(screen.getAllByRole('tab')).toHaveLength(1);
  expect(screen.getByText(/Đã xuất và đóng.*copy\.dxf/)).toBeInTheDocument();
});

it('keeps a failed export close dialog visible and allows Cancel without losing history',async()=>{
  circle();const a=getCadWorkspace(),map=store().entities,history=store().undoStack;
  vi.mocked(invoke).mockRejectedValueOnce(Error('disk full'));
  fireEvent.click(screen.getByRole('button',{name:/Close drawing/}));fireEvent.click(screen.getByRole('button',{name:'Export copy & close'}));
  await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent('disk full'));
  expect(screen.getByRole('dialog')).toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'Cancel'}));
  expect(getCadWorkspace()).toBe(a);expect(store().entities).toBe(map);expect(store().undoStack).toBe(history);
});

it('canceling the destination picker retains the dirty close dialog and exact history',async()=>{
  circle();const a=getCadWorkspace(),map=store().entities,history=store().undoStack;
  vi.mocked(save).mockResolvedValueOnce(null);vi.mocked(invoke).mockClear();
  fireEvent.click(screen.getByRole('button',{name:/Close drawing/}));fireEvent.click(screen.getByRole('button',{name:'Export copy & close'}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Export copy & close'})).toBeEnabled());
  expect(save).toHaveBeenCalledTimes(1);expect(invoke).not.toHaveBeenCalled();expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(getCadWorkspace()).toBe(a);expect(store().entities).toBe(map);expect(store().undoStack).toBe(history);
  fireEvent.click(screen.getByRole('button',{name:'Cancel'}));expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('a newer document during export keeps the tab and shows the failure inside the close dialog',async()=>{
  circle();const a=getCadWorkspace();let complete!:(value:unknown)=>void,content='';
  vi.mocked(invoke).mockImplementation(async(command,args:any)=>{if(command==='create_cad_selected_copy'){content=args.content;return new Promise(resolve=>{complete=resolve;});}return content;});
  fireEvent.click(screen.getByRole('button',{name:/Close drawing/}));fireEvent.click(screen.getByRole('button',{name:'Export copy & close'}));
  await waitFor(()=>expect(complete).toBeDefined());
  act(()=>{['CIRCLE','30,0','5'].forEach(a.controller.submit);});
  await act(async()=>{complete({path:'copy.dxf',content});});
  await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent(/session đã thay đổi/));
  expect(screen.getByRole('dialog')).toBeInTheDocument();expect(store().entities.size).toBe(2);expect(getCadWorkspace()).toBe(a);
});
