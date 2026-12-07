import {save} from '@tauri-apps/plugin-dialog';
import {webcrypto} from 'node:crypto';
import {act,cleanup,fireEvent,render,screen,within,waitFor} from '@testing-library/react';
import {invoke} from '@tauri-apps/api/core';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import MiniCad from '../../../pages/MiniCad';
import {useEditorStore} from '../../../lib/dxf-editor/store';
import {getCadWorkspace,resetCadDrawing,cadIsDirty} from '../workspaceSession';
import {documentFingerprint} from '../quoteBridge';
import {getLayerDocument} from '../layerDocument';
import type {CADEntity} from '../../../lib/dxf-editor/types';
vi.mock('../MiniCadCanvas',()=>({MiniCadCanvas:()=> <div aria-label="CAD canvas"/>}));
vi.mock('@tauri-apps/plugin-dialog',()=>({open:vi.fn(),save:vi.fn()}));
vi.stubGlobal('crypto',webcrypto);
const store=()=>useEditorStore.getState(),session=()=>getCadWorkspace().controller;
const source:CADEntity[]=[{id:'a',type:'LINE',start:{x:0,y:0},end:{x:100,y:0},layer:'0',color:'#ffffff',visible:true,locked:false},{id:'b',type:'CIRCLE',center:{x:50,y:50},radius:10,layer:'0',color:'#ff0000',visible:true,locked:false}];
const button=(name:string)=>screen.getByRole('button',{name});
const change=(name:string,value:string,role='combobox')=>fireEvent.change(screen.getByRole(role,{name}),{target:{value}});
function enter(value:string){const input=screen.getByRole('textbox',{name:'CAD command'});fireEvent.change(input,{target:{value}});fireEvent.submit(input.closest('form')!);}
function select(ids:string[]){act(()=>store().setSelection(ids));}
function addCut(){fireEvent.click(button('Layer Manager'));fireEvent.click(button('New layer'));change('Layer name','CUT','textbox');fireEvent.click(button('Apply layer'));return [...getLayerDocument(store().entities).layers.values()].find(l=>l.name==='CUT')!.id;}
beforeEach(()=>{vi.mocked(save).mockReset().mockResolvedValue('copy.dxf');store().reset();resetCadDrawing();render(<MemoryRouter><MiniCad/></MemoryRouter>);act(()=>{store().setEntities(source);getCadWorkspace().baseline=documentFingerprint(source);});});
afterEach(cleanup);
it('opens LA/LAYER manager and filters as view-only state',()=>{
  const m=store().entities;enter('LA');expect(screen.getByRole('dialog',{name:'Layer Manager'})).toBeVisible();change('Layer filter','missing','textbox');expect(screen.queryByRole('button',{name:'Edit layer 0'})).not.toBeInTheDocument();
  expect(store().entities).toBe(m);expect(cadIsDirty()).toBe(false);fireEvent.click(button('Close Layer Manager'));enter('LAYER');expect(screen.getByRole('dialog',{name:'Layer Manager'})).toBeVisible();
});
it('stages create, validates names, commits once, renames stable membership and UndoRedo',()=>{
  const id=addCut(),created=store().entities;expect(store().undoStack).toHaveLength(1);expect(cadIsDirty()).toBe(true);expect(getLayerDocument(created).current).toBe('0');
  fireEvent.click(button('New layer'));change('Layer name',' cut ','textbox');fireEvent.click(button('Apply layer'));expect(store().entities).toBe(created);expect(screen.getByRole('status')).toHaveTextContent(/tồn tại/);fireEvent.click(button('Cancel layer'));
  fireEvent.click(button('Edit layer CUT'));change('Layer name','LASER','textbox');expect(getLayerDocument(store().entities).layers.get(id)?.name).toBe('CUT');fireEvent.click(button('Apply layer'));expect(getLayerDocument(store().entities).layers.get(id)?.name).toBe('LASER');
  fireEvent.click(button('Undo'));expect(getLayerDocument(store().entities).layers.get(id)?.name).toBe('CUT');fireEvent.click(button('Undo'));expect(cadIsDirty()).toBe(false);fireEvent.click(button('Redo'));expect(getLayerDocument(store().entities).layers.has(id)).toBe(true);
});
it('current changes creation only, current flags guarded, Draw uses current/defaults',()=>{
  const id=addCut();select(['a']);change('Current layer',id);expect(store().entities.get('a')!.layer).toBe('0');expect(store().selectedIds.has('a')).toBe(true);
  fireEvent.click(button('Lock CUT'));expect(getLayerDocument(store().entities).layers.get(id)?.locked).toBe(false);
  select([]);change('Property color','ByLayer');change('Property linetype','Dashed');change('Property lineweight','0.50');fireEvent.click(button('Apply properties'));
  enter('LINE');enter('10,20');enter('30,20');enter('SELECT');const added=[...store().entities.values()].find(e=>!['a','b'].includes(e.id))!;
  expect(added).toMatchObject({layer:id,color:'ByLayer',lineType:'Dashed',lineWeight:'0.50'});expect(getLayerDocument(store().entities).current).toBe(id);
  fireEvent.click(button('Undo'));expect(store().entities.size).toBe(2);expect(getLayerDocument(store().entities).current).toBe(id);fireEvent.click(button('Redo'));expect(store().entities.get(added.id)).toEqual(added);
});
it('mixed properties keep unchanged fields and apply atomic batch without changing current',()=>{
  const id=addCut();select(['a','b']);expect(screen.getByRole('combobox',{name:'Property color'})).toHaveValue('');const before=store().entities;
  change('Property layer',id);change('Property linetype','Dashed');expect(store().entities).toBe(before);fireEvent.click(button('Apply properties'));
  expect(store().entities.get('a')).toMatchObject({layer:id,color:'#ffffff',lineType:'Dashed'});expect(store().entities.get('b')).toMatchObject({layer:id,color:'#ff0000',lineType:'Dashed'});expect(getLayerDocument(store().entities).current).toBe('0');expect(store().undoStack).toHaveLength(2);
  fireEvent.click(button('Undo'));expect(store().entities.get('a')).toBe(source[0]);expect(store().entities.get('b')).toBe(source[1]);
});
it('selection/context changes discard staged fields and stale Apply cannot commit',()=>{
  select(['a']);change('Property color','#0000ff');select(['b']);expect(button('Apply properties')).toBeDisabled();expect(screen.getByRole('combobox',{name:'Property color'})).toHaveValue('#ff0000');
  change('Property color','#00ff00');act(()=>store().setEntities(source));expect(button('Apply properties')).toBeDisabled();expect(store().undoStack).toHaveLength(0);
});
it('Undo discards pending first, Redo refuses pending and cancel/no-op preserve branch',()=>{
  addCut();fireEvent.click(button('Undo'));const redo=store().redoStack;select(['a']);change('Property color','#0000ff');enter('REDO');expect(store().redoStack).toBe(redo);expect(button('Apply properties')).toBeEnabled();
  fireEvent.click(button('Undo'));expect(button('Apply properties')).toBeDisabled();expect(store().redoStack).toBe(redo);expect(cadIsDirty()).toBe(false);
  change('Property color','#ffffff');fireEvent.click(button('Apply properties'));expect(store().redoStack).toBe(redo);change('Property color','#00ff00');fireEvent.click(button('Cancel properties'));expect(store().redoStack).toBe(redo);
  fireEvent.click(button('Redo'));expect([...getLayerDocument(store().entities).layers.values()].some(l=>l.name==='CUT')).toBe(true);
});
it('hide/freeze prune selection, preserve raw geometry and thaw preserves off',()=>{
  const id=addCut();select(['a']);change('Property layer',id);fireEvent.click(button('Apply properties'));const raw=store().entities.get('a');
  fireEvent.click(button('On CUT'));expect(store().selectedIds.size).toBe(0);expect(store().entities.get('a')).toBe(raw);
  fireEvent.click(button('Freeze CUT'));fireEvent.click(button('Freeze CUT'));expect(getLayerDocument(store().entities).layers.get(id)).toMatchObject({on:false,frozen:false});
  enter('ALL');expect(store().selectedIds.has('a')).toBe(false);expect(store().selectedIds.has('b')).toBe(true);
  fireEvent.click(button('Undo'));expect(getLayerDocument(store().entities).layers.get(id)?.frozen).toBe(true);
});
it('locked layer allows inspection but mixed style/Move/Delete/Trim writes reject',()=>{
  const id=addCut();select(['a']);change('Property layer',id);fireEvent.click(button('Apply properties'));fireEvent.click(button('Lock CUT'));select(['a','b']);const before=store().entities;
  change('Property color','#0000ff');fireEvent.click(button('Apply properties'));expect(store().entities).toBe(before);
  fireEvent.click(button('Cancel properties'));enter('MOVE');expect(session().getSnapshot().tool).toBe('select');enter('DELETE');expect(store().entities).toBe(before);
  enter('TR');change('Modify target','a');change('Modify pick (mm)','30,0','textbox');fireEvent.click(button('Xem trước'));expect(button('Xác nhận Modify')).toBeDisabled();expect(store().entities).toBe(before);
});
it('layer style resolves ByLayer but leaves explicit source style untouched',()=>{
  const id=addCut();select(['a']);change('Property layer',id);change('Property color','ByLayer');fireEvent.click(button('Apply properties'));
  fireEvent.click(button('Edit layer CUT'));change('Layer color','#00ff00');fireEvent.click(button('Apply layer'));expect(screen.getByLabelText('Effective color')).toHaveTextContent('#00ff00');expect(store().entities.get('a')!.color).toBe('ByLayer');expect(store().entities.get('b')!.color).toBe('#ff0000');
});
it('delete confirmation blocks unrelated input, Undo/Cancel safe, confirmed delete undoable',()=>{
  const id=addCut(),before=store().entities;fireEvent.click(button('Delete layer CUT'));const dialog=screen.getByRole('dialog',{name:'Delete layer'});expect(dialog).toBeVisible();
  enter('LINE');expect(session().getSnapshot().tool).toBe('select');fireEvent.keyDown(window,{key:'z',ctrlKey:true});expect(screen.queryByRole('dialog',{name:'Delete layer'})).not.toBeInTheDocument();expect(store().entities).toBe(before);
  fireEvent.click(button('Delete layer CUT'));fireEvent.click(within(screen.getByRole('dialog',{name:'Delete layer'})).getByRole('button',{name:'Confirm delete layer'}));expect(getLayerDocument(store().entities).layers.has(id)).toBe(false);fireEvent.click(button('Undo'));expect(getLayerDocument(store().entities).layers.has(id)).toBe(true);
});
it('ByBlock displayed/preserved, new assignment disabled, unsupported mixed write rejects',()=>{
  act(()=>{store().setEntities([{...source[0],color:'ByBlock'}, {...source[1],type:'ARC',startAngle:0,endAngle:1} as CADEntity]);});select(['a']);expect(screen.getByRole('combobox',{name:'Property color'})).toHaveValue('ByBlock');expect(screen.getByRole('option',{name:'ByBlock (preserved)'})).toBeDisabled();
  change('Property linetype','Dashed');fireEvent.click(button('Apply properties'));expect(store().entities.get('a')!.color).toBe('ByBlock');select(['a','b']);change('Property color','#0000ff');const before=store().entities;fireEvent.click(button('Apply properties'));expect(store().entities).toBe(before);
});
it('manager close/filter/lineweight view changes do not dirty or discard Redo',()=>{
  addCut();fireEvent.click(button('Undo'));const redo=store().redoStack;fireEvent.click(screen.getByRole('checkbox',{name:'Display lineweight'}));change('Layer filter','0','textbox');fireEvent.click(button('Close Layer Manager'));expect(cadIsDirty()).toBe(false);expect(store().redoStack).toBe(redo);
});
it('failed qualified layer export preserves current source/history and dirty state',async()=>{
  addCut();vi.mocked(invoke).mockClear().mockRejectedValueOnce(Error('disk full'));const map=store().entities,history=store().undoStack;
  fireEvent.click(button('Export DXF copy'));await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent('disk full'));
  expect(invoke).toHaveBeenCalledWith('create_cad_selected_copy',expect.anything());expect(store().entities).toBe(map);expect(store().undoStack).toBe(history);expect(cadIsDirty()).toBe(true);
});
