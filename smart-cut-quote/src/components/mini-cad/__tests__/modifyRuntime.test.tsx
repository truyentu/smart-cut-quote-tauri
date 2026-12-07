import { webcrypto } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CADEntity, LineEntity } from '../../../lib/dxf-editor/types';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { cadIsDirty, getCadWorkspace, resetCadDrawing } from '../workspaceSession';
import { documentFingerprint } from '../quoteBridge';
import MiniCad from '../../../pages/MiniCad';

vi.mock('../MiniCadCanvas', () => ({MiniCadCanvas:() => <div aria-label="CAD canvas"/>}));
vi.stubGlobal('crypto',webcrypto);
const store = () => useEditorStore.getState(), session = () => getCadWorkspace().controller;
const line = (id:string,x1:number,y1:number,x2:number,y2:number,extra={}):LineEntity => ({id,type:'LINE',start:{x:x1,y:y1},end:{x:x2,y:y2},layer:'CUT',color:'#abcdef',visible:true,locked:false,...extra});
const source:CADEntity[] = [line('T1',20,90,150,90),line('B1',65,65,65,115),line('B2',115,65,115,115,{locked:true}),line('L1',20,125,50,125),line('B3',80,115,80,145),{id:'C1',type:'CIRCLE',center:{x:95,y:35},radius:12,layer:'CUT',color:'#abcdef',visible:true,locked:false},line('H1',90,70,90,110,{visible:false})];
const button = (name:string) => screen.getByRole('button',{name});
const field = () => screen.getByRole('textbox',{name:'CAD command'});
function enter(text:string) { fireEvent.change(field(),{target:{value:text}}); fireEvent.submit(field().closest('form')!); }
function change(name:string,value:string,role='textbox') { fireEvent.change(screen.getByRole(role,{name}),{target:{value}}); }
function target(id:string) { change('Modify target',id,'combobox'); }
function preview(pick:string) { change('Modify pick (mm)',pick); fireEvent.click(button('Xem trước')); }
function accept() { fireEvent.click(button('Xác nhận Modify')); }
beforeEach(() => {
  store().reset(); resetCadDrawing();
  render(<MemoryRouter><MiniCad/></MemoryRouter>);
  act(() => { getCadWorkspace().baseline = documentFingerprint(source); store().setEntities(source); });
});
afterEach(cleanup);

it('enables toolbar tools and TR/EX/O aliases without changing the document', () => {
  const entities = store().entities, undo = store().undoStack;
  for (const [name,alias,tool] of [['Trim','TR','trim'],['Extend','EX','extend'],['Offset','O','offset']]) {
    expect(button(name)).toBeEnabled(); fireEvent.click(button(name)); expect(session().getSnapshot().tool).toBe(tool);
    fireEvent.keyDown(field(),{key:'Escape'}); enter(alias); expect(session().getSnapshot().tool).toBe(tool);
  }
  expect(store().entities).toBe(entities); expect(store().undoStack).toBe(undo); expect(cadIsDirty()).toBe(false);
});
it('Quick Trim previews both complements and commits a single atomic transaction with stable Redo IDs', () => {
  const original = store().entities, selected = store().selectedIds;
  enter('TRIM'); target('T1'); preview('90,90');
  expect(button('Xác nhận Modify')).toBeEnabled(); expect(store().entities).toBe(original); expect(store().undoStack).toHaveLength(0);
  accept(); const trimmed = store().entities, split = [...trimmed.values()].find(e => !original.has(e.id));
  expect(store().entities.get('T1')).toEqual({...source[0],end:{x:65,y:90}});
  expect(split).toMatchObject({...source[0],id:expect.any(String),start:{x:115,y:90}}); expect(split!.id).not.toBe('T1');
  expect(store().entities.get('B1')).toBe(source[1]); expect(store().entities.get('B2')).toBe(source[2]); expect(store().selectedIds).toEqual(selected);
  expect(store().undoStack).toHaveLength(1); expect(cadIsDirty()).toBe(true); expect(button('Xác nhận Modify')).toBeDisabled();
  enter('SELECT'); enter('UNDO'); expect(store().entities).toEqual(original); expect(cadIsDirty()).toBe(false);
  enter('REDO'); expect(store().entities).toEqual(trimmed); expect(store().entities.get(split!.id)).toBe(split);
});
it('explicit boundaries require acceptance, allow locked LINE and exclude target', () => {
  enter('TR'); target('T1'); change('Boundary mode','explicit','combobox');
  expect(screen.queryByRole('checkbox',{name:'H1 · LINE boundary'})).not.toBeInTheDocument();
  preview('90,90'); expect(button('Xác nhận Modify')).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox',{name:'T1 · LINE boundary'}));
  fireEvent.click(screen.getByRole('checkbox',{name:'B1 · LINE boundary'}));
  fireEvent.click(screen.getByRole('checkbox',{name:'B2 · LINE boundary'}));
  fireEvent.click(button('Nhận bộ biên')); preview('90,90'); expect(button('Xác nhận Modify')).toBeEnabled();
  fireEvent.click(screen.getByRole('checkbox',{name:'B2 · LINE boundary'})); expect(button('Xác nhận Modify')).toBeDisabled();
  fireEvent.click(button('Nhận bộ biên')); preview('90,90'); accept();
  expect(store().entities.get('T1')).toMatchObject({start:{x:20,y:90},end:{x:65,y:90}});
  expect(store().entities.size).toBe(source.length);
});
it('Extend changes only the picked endpoint and preserves all source attributes', () => {
  enter('EX'); target('L1'); preview('49,125'); accept();
  expect(store().entities.get('L1')).toEqual({...source[3],end:{x:80,y:125}}); expect(store().undoStack).toHaveLength(1);
  enter('SELECT'); enter('UNDO'); expect(store().entities.get('L1')).toBe(source[3]); enter('REDO'); expect(store().entities.get('L1')).toMatchObject({end:{x:80,y:125}});
});
it.each([['T1','90,105',{type:'LINE',start:{x:20,y:100},end:{x:150,y:100}}],['C1','120,35',{type:'CIRCLE',center:{x:95,y:35},radius:22}],['C1','95,35',{type:'CIRCLE',center:{x:95,y:35},radius:2}]])('Offset %s/%s creates a new styled entity and leaves source untouched', (id,pick,expected) => {
  const original = store().entities;
  enter('OFFSET'); target(id); change('Offset distance (mm)','10'); preview(pick); accept();
  const added = [...store().entities.values()].find(e => !original.has(e.id))!;
  expect(added).toMatchObject({...expected,layer:'CUT',color:'#abcdef',locked:false,visible:true}); expect(original.has(added.id)).toBe(false);
  for (const [key,value] of original) expect(store().entities.get(key)).toBe(value);
  expect(store().undoStack).toHaveLength(1);
  enter('SELECT'); enter('UNDO'); expect(store().entities).toEqual(original); enter('REDO'); expect(store().entities.get(added.id)).toBe(added);
});
it('invalid replacement input clears the candidate and cannot commit the previous result', () => {
  enter('O'); target('C1'); change('Offset distance (mm)','10'); preview('120,35'); expect(button('Xác nhận Modify')).toBeEnabled();
  change('Offset distance (mm)','NaN'); expect(button('Xác nhận Modify')).toBeDisabled(); fireEvent.click(button('Xem trước'));
  expect(screen.getByRole('status')).toHaveTextContent(/Khoảng cách/); expect(store().undoStack).toHaveLength(0);
  change('Offset distance (mm)','12'); preview('95,35'); expect(screen.getByRole('status')).toHaveTextContent(/bán kính/); expect(button('Xác nhận Modify')).toBeDisabled();
  change('Offset distance (mm)','10'); preview('120,35'); change('Modify pick (mm)','NaN,0'); expect(button('Xác nhận Modify')).toBeDisabled();
  fireEvent.click(button('Xem trước')); expect(store().entities.size).toBe(source.length);
});
it('refuses a stale preview after document replacement and keeps intervening geometry', () => {
  enter('TR'); target('T1'); preview('90,90');
  act(() => store().setEntities(source.map(e => e.id === 'B1' ? {...e,locked:true} : e)));
  const current = store().entities; accept();
  expect(store().entities).toBe(current); expect(store().undoStack).toHaveLength(0); expect(button('Xác nhận Modify')).toBeDisabled();
});
it('Undo clears candidate, then active tool, then document; active Redo refuses without dropping preview', () => {
  enter('O'); target('C1'); change('Offset distance (mm)','10'); preview('120,35'); accept();
  const geometry = store().entities, undo = store().undoStack;
  preview('95,35'); fireEvent.keyDown(field(),{key:'y',ctrlKey:true}); expect(button('Xác nhận Modify')).toBeEnabled();
  fireEvent.click(button('Undo')); expect(button('Xác nhận Modify')).toBeDisabled(); expect(store().undoStack).toBe(undo);
  fireEvent.click(button('Undo')); expect(session().getSnapshot().tool).toBe('select'); expect(store().entities).toBe(geometry);
  fireEvent.click(button('Undo')); expect(store().entities.size).toBe(source.length); expect(cadIsDirty()).toBe(false);
  fireEvent.click(button('Redo')); expect(store().entities).toEqual(geometry);
});
it('errors, boundary edits, cancel and tool changes preserve Redo; a new commit invalidates it', () => {
  enter('O'); target('C1'); change('Offset distance (mm)','10'); preview('120,35'); accept(); enter('SELECT'); enter('UNDO');
  const redo = store().redoStack, clean = store().entities;
  enter('TR'); target('T1'); preview('65,90'); fireEvent.click(button('Hủy Modify'));
  enter('EX'); target('L1'); preview('35,125'); enter('O'); target('C1'); change('Offset distance (mm)','12'); preview('95,35');
  fireEvent.keyDown(field(),{key:'Escape'}); expect(store().redoStack).toBe(redo); expect(store().entities).toBe(clean);
  enter('REDO'); expect(store().entities.size).toBe(source.length+1); enter('UNDO');
  enter('EX'); target('L1'); preview('49,125'); accept(); expect(store().redoStack).toHaveLength(0); expect(cadIsDirty()).toBe(true);
});
it('rejects locked/unsupported targets atomically and typed pick only previews before explicit confirmation', () => {
  enter('TR'); target('B2'); preview('115,90'); expect(button('Xác nhận Modify')).toBeDisabled(); expect(screen.getByRole('status')).toHaveTextContent(/khóa/);
  target('C1'); preview('95,35'); expect(button('Xác nhận Modify')).toBeDisabled();
  target('T1'); enter('90,90'); expect(button('Xác nhận Modify')).toBeEnabled(); expect(store().undoStack).toHaveLength(0);
  fireEvent.keyDown(field(),{key:'Escape'}); expect(session().getSnapshot().tool).toBe('select'); expect(store().entities.size).toBe(source.length);
});
