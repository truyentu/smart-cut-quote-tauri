import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { createMiniCadSession } from '../session';
import { resetCadDrawing } from '../workspaceSession';
vi.mock('../MiniCadCanvas', () => ({ MiniCadCanvas: () => <div aria-label="CAD canvas" /> }));
import MiniCad from '../../../pages/MiniCad';
const store=()=>useEditorStore.getState(), entities=()=>store().getEntitiesArray();
beforeEach(()=>{store().reset();resetCadDrawing();});
afterEach(cleanup);
it('buffers PLINE vertices, locally removes one, then finishes one open object and history step',()=>{
  const s=createMiniCadSession();s.submit('PL');s.submit('0,0');s.submit('@20,0');s.submit('@0,10');
  expect(entities()).toHaveLength(0);expect(store().undoStack).toHaveLength(0);
  s.submit('U');expect(s.getSnapshot().points).toHaveLength(2);s.submit('@0,30');s.submit('');
  const original=entities();expect(original).toHaveLength(1);expect(original[0]).toMatchObject({type:'POLYLINE',closed:false,vertices:[{x:0,y:0},{x:20,y:0},{x:20,y:30}]});
  expect(store().undoStack).toHaveLength(1);s.undo();expect(entities()).toHaveLength(0);s.redo();expect(entities()).toEqual(original);
});
it('requires three unique consecutive vertices to Close; does not duplicate the first',()=>{
  const s=createMiniCadSession();s.submit('PLINE');s.submit('0,0');s.submit('20,0');s.submit('C');
  expect(entities()).toHaveLength(0);expect(s.getSnapshot().points).toHaveLength(2);
  s.submit('0,0');expect(s.getSnapshot().points).toHaveLength(2);
  s.submit('20,30');s.submit('CLOSE');expect(entities()[0]).toMatchObject({type:'POLYLINE',closed:true,vertices:[{x:0,y:0},{x:20,y:0},{x:20,y:30}]});
});
it('abandons the whole transient path on global Undo/Escape/tool switch without clearing redo',()=>{
  const s=createMiniCadSession();s.submit('CIRCLE');s.submit('0,0');s.submit('2');s.undo();const redo=store().redoStack;
  for(const end of [()=>s.submit('UNDO'),()=>s.cancel(),()=>s.submit('LINE')]){
    s.submit('PLINE');s.submit('0,0');s.submit('10,0');expect(s.getSnapshot().points).toHaveLength(2);
    end();expect(s.getSnapshot().points).toHaveLength(0);expect(entities()).toHaveLength(0);expect(store().redoStack).toBe(redo);
  }s.cancel();s.redo();expect(entities()).toHaveLength(1);
});
it('creates a negative-direction rectangle as one closed four-vertex object, rejects zero width/height',()=>{
  const s=createMiniCadSession();s.submit('REC');s.submit('10,20');s.submit('10,40');s.submit('NaN,0');
  expect(entities()).toHaveLength(0);expect(s.getSnapshot().points).toEqual([{x:10,y:20}]);
  s.submit('@-30,-40');expect(entities()).toHaveLength(1);expect(entities()[0]).toMatchObject({type:'POLYLINE',closed:true,vertices:[{x:10,y:20},{x:-20,y:20},{x:-20,y:-20},{x:10,y:-20}]});
  expect(store().undoStack).toHaveLength(1);const original=entities();s.undo();expect(entities()).toHaveLength(0);s.redo();expect(entities()).toEqual(original);
});
it('moves/copies/deletes a finished path atomically with stable IDs and complete vertices',()=>{
  const s=createMiniCadSession();s.submit('RECTANG');s.submit('0,0');s.submit('20,30');const id=entities()[0].id;store().setSelection([id]);
  s.submit('MOVE');s.submit('0,0');s.submit('@10,5');expect(entities()[0]).toMatchObject({id,vertices:[{x:10,y:5},{x:30,y:5},{x:30,y:35},{x:10,y:35}]});
  s.submit('COPY');s.submit('0,0');s.submit('@50,0');s.cancel();expect(entities()).toHaveLength(2);expect(entities()[1].id).not.toBe(id);
  s.deleteSelection();expect(entities()).toHaveLength(1);s.undo();expect(entities()).toHaveLength(2);
});
it('allows a self-crossing path as drawing geometry and keeps invalid points out of the buffer',()=>{
  const s=createMiniCadSession();s.submit('PLINE');for(const p of ['0,0','20,20','0,20','20,0','1000001,0'])s.submit(p);
  expect(s.getSnapshot().points).toHaveLength(4);s.submit('CLOSE');expect(entities()).toHaveLength(1);
});
it('connects both ribbon tools and the real command form, with whole-object Undo',()=>{
  render(<MemoryRouter><MiniCad/></MemoryRouter>);
  const enter=(text:string)=>{const input=screen.getByRole('textbox',{name:'CAD command'});fireEvent.change(input,{target:{value:text}});fireEvent.submit(input.closest('form')!);};
  fireEvent.click(screen.getByRole('button',{name:/Rectangle/}));enter('0,0');enter('100,60');
  fireEvent.click(screen.getByRole('button',{name:/Polyline/}));enter('150,0');enter('@30,0');enter('@0,20');enter('CLOSE');
  expect(entities()).toHaveLength(2);expect(entities().every(e=>e.type==='POLYLINE')).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'Undo'}));expect(entities()).toHaveLength(1);
});
