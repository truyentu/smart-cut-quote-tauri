import {webcrypto} from 'node:crypto';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {CADEntity,LineEntity} from '../../../lib/dxf-editor/types';
import {useEditorStore} from '../../../lib/dxf-editor/store';
import {getCadWorkspace,resetCadDrawing,cadIsDirty} from '../workspaceSession';
import {documentFingerprint} from '../quoteBridge';
import {getLayerDocument,bindLayerDocument} from '../layerDocument';
import {exportDxfCopy} from '../dxfFileSession';
import MiniCad from '../../../pages/MiniCad';
vi.mock('../MiniCadCanvas',()=>({MiniCadCanvas:()=> <div aria-label="CAD canvas"/>}));vi.stubGlobal('crypto',webcrypto);
const style={layer:'0',color:'#ffffff',visible:true,locked:false,lineType:'Dashed',lineWeight:'0.50'};
const line:LineEntity={id:'L',type:'LINE',start:{x:12,y:20},end:{x:14,y:20},...style};
const source:CADEntity[]=[line,{id:'C',type:'CIRCLE',center:{x:12,y:20},radius:2,...style},{id:'A',type:'ARC',center:{x:12,y:20},radius:2,startAngle:0,endAngle:1.5*Math.PI,...style},{id:'P',type:'POLYLINE',vertices:[{x:12,y:20},{x:14,y:20},{x:14,y:22}],closed:true,...style}];
const store=()=>useEditorStore.getState(),s=()=>getCadWorkspace().controller,t=()=>s().transform;
const change=(name:string,value:string)=>fireEvent.change(screen.getByRole('textbox',{name}),{target:{value}}),button=(name:string)=>screen.getByRole('button',{name});
function mount(){if(!screen.queryByRole('main',{name:'Mini CAD workspace'}))render(<MemoryRouter><MiniCad/></MemoryRouter>);}
function preview(tool:'rotate'|'mirror'|'scale'='rotate',patch={}){s().start(tool);t().edit({baseText:'10,20',axisText:'10,30',valueText:tool==='scale'?'2':'90',...patch});t().preview();}
beforeEach(()=>{store().reset();resetCadDrawing();mount();act(()=>{store().updateSettings({autoDetectErrors:false});store().setEntities(structuredClone(source));getCadWorkspace().baseline=documentFingerprint(store().getEntitiesArray());store().setSelection(['L','C','A','P']);});});afterEach(cleanup);

it.each([['RO','rotate'],['ROTATE','rotate'],['MI','mirror'],['MIRROR','mirror'],['SC','scale'],['SCALE','scale']] as const)('%s starts %s preserving selection and document', (alias,tool)=>{
  const map=store().entities,selection=store().selectedIds;s().submit(alias);expect(s().getSnapshot().tool).toBe(tool);expect(s().getSnapshot().transform?.tool).toBe(tool);expect(store().entities).toBe(map);expect(store().selectedIds).toBe(selection);expect(cadIsDirty()).toBe(false);
});
it('toolbar and panel select after start, preview transient, Apply one batch and UndoRedo restore exact snapshots',()=>{
  store().setSelection([]);mount();fireEvent.click(button('Rotate'));const checkbox=screen.getByRole('checkbox',{name:'Select transform L'});fireEvent.click(checkbox);
  change('Transform base (mm)','10,20');change('Rotation angle (deg)','90');const before=store().entities,doc=getLayerDocument(before);
  fireEvent.click(button('Preview transform'));expect(t().candidate()).toHaveLength(1);expect(store().entities).toBe(before);expect(cadIsDirty()).toBe(false);
  fireEvent.click(button('Apply transform'));expect(store().undoStack).toHaveLength(1);expect(store().entities.get('L')).toEqual({...line,start:{x:10,y:22},end:{x:10,y:24}});expect(getLayerDocument(store().entities)).toBe(doc);expect(s().getSnapshot().tool).toBe('select');
  const after=store().entities;fireEvent.click(button('Undo'));expect(store().entities).toEqual(before);expect(cadIsDirty()).toBe(false);fireEvent.click(button('Redo'));expect(store().entities).toEqual(after);
});
it('Mirror keep allocates new IDs once, keeps all source objects/styles and Redo identities',()=>{
  const before=store().entities;preview('mirror');expect(s().getSnapshot().transform?.eraseSource).toBe(false);expect(store().entities).toBe(before);t().apply();
  expect(store().entities.size).toBe(8);expect(store().undoStack).toHaveLength(1);for(const [id,e]of before)expect(store().entities.get(id)).toBe(e);
  const added=[...store().entities.values()].filter(e=>!before.has(e.id));expect(new Set(added.map(e=>e.id)).size).toBe(4);added.forEach(e=>expect(e).toMatchObject(style));
  t().apply();expect(store().undoStack).toHaveLength(1);s().undo();expect(store().entities).toEqual(before);s().redo();added.forEach(e=>expect(store().entities.get(e.id)).toBe(e));
});
it('Mirror erase dialog Back/Escape preserves preview and blocks background session and keyboard mutation',()=>{
  mount();act(()=>preview('mirror',{eraseSource:true}));const before=store().entities;fireEvent.click(button('Apply transform'));expect(screen.getByRole('dialog',{name:'Mirror erase source'})).toBeInTheDocument();const candidate=t().candidate();
  act(()=>{s().start('line');s().submit('DELETE');s().deleteSelection();s().select(['L'],true);s().point({x:0,y:0});t().edit({baseText:'0,0'});t().preview();});expect(store().entities).toBe(before);expect(t().candidate()).toBe(candidate);expect(store().selectedIds.size).toBe(4);
  fireEvent.keyDown(window,{key:'Escape'});expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(t().candidate()).toBe(candidate);expect(s().getSnapshot().transform?.eraseSource).toBe(true);
  fireEvent.click(button('Apply transform'));fireEvent.click(button('Back to mirror'));expect(t().candidate()).toBe(candidate);expect(store().undoStack).toHaveLength(0);
});
it('confirmed Mirror erase replaces the whole set in one recoverable history transaction',()=>{
  const before=store().entities;preview('mirror',{eraseSource:true});t().apply();expect(t().modal()).toBe(true);expect(store().entities).toBe(before);t().confirmErase();expect(store().entities.size).toBe(4);expect([...before.keys()].every(id=>!store().entities.has(id))).toBe(true);expect(store().undoStack).toHaveLength(1);
  const after=store().entities;s().undo();expect(store().entities).toEqual(before);expect(store().selectedIds).toEqual(new Set(['L','C','A','P']));s().redo();expect(store().entities).toEqual(after);
});
it.each(['locked','hidden','layerLock','layerOff','xref','unsupported'] as const)('whole-set %s eligibility rejects without partial mutation',kind=>{
  const map=new Map(store().entities),e={...map.get('C')!};if(kind==='locked')e.locked=true;if(kind==='hidden')e.visible=false;if(kind==='unsupported')(e as any).type='TEXT';if(kind==='xref')e.layer='xref|CUT';map.set('C',e);
  const doc=getLayerDocument(map);if(kind==='layerLock'||kind==='layerOff'){const layers=new Map(doc.layers);layers.set('0',{...layers.get('0')!,...(kind==='layerLock'?{locked:true}:{on:false})});bindLayerDocument(map,{...doc,layers});}
  useEditorStore.setState({entities:map});preview();expect(t().candidate()).toBeNull();t().apply();expect(store().entities).toBe(map);expect(store().undoStack).toHaveLength(0);
});
it.each(['params','selection','map','layers'] as const)('%s changes invalidate preview and stale Apply cannot write',kind=>{
  preview();const before=store().entities;if(kind==='params')t().edit({valueText:'45'});if(kind==='selection')store().setSelection(['L']);if(kind==='map')store().setEntities([...store().entities.values()]);if(kind==='layers')bindLayerDocument(before,{...getLayerDocument(before),revision:1});
  expect(t().candidate()).toBeNull();const current=store().entities;t().apply();expect(store().entities).toBe(current);expect(store().undoStack).toHaveLength(0);
});
it('no-op/reject/cancel retain Redo; a new commit replaces the branch',()=>{
  preview();t().apply();s().undo();const redo=store().redoStack;
  for(const [tool,valueText]of [['rotate','360'],['scale','1'],['scale','0'],['rotate','NaN']] as const){preview(tool,{valueText});expect(t().candidate()).toBeNull();s().cancel();expect(store().redoStack).toBe(redo);}
  preview('scale');t().apply();expect(store().redoStack).toHaveLength(0);expect(store().undoStack).toHaveLength(1);
});
it.each(['Escape','Undo','switch'] as const)('%s cancels the entire active transform without touching document/history',how=>{
  preview();t().apply();s().undo();const before=store().entities,redo=store().redoStack;preview('mirror');
  if(how==='Escape')s().escape();else if(how==='Undo')s().undo();else s().start('circle');expect(s().getSnapshot().transform).toBeNull();expect(store().entities).toBe(before);expect(store().redoStack).toBe(redo);
});
it('active Redo refuses without losing preview and idle Redo restores committed entities',()=>{
  preview();t().apply();const committed=store().entities;s().undo();preview('mirror');const candidate=t().candidate();s().redo();expect(t().candidate()).toBe(candidate);expect(store().entities.size).toBe(4);s().undo();s().redo();expect(store().entities).toEqual(committed);
});
it('armed point input uses relative/polar adapter; numeric command only previews and never applies',()=>{
  s().submit('MI');t().armPoint('base');s().previewInput('10,20');s().acceptInput();t().armPoint('axis');s().previewInput('@10<90');s().acceptInput();expect(s().getSnapshot().transform).toMatchObject({baseText:'10,20',axisText:'10,30'});t().preview();expect(t().candidate()).toHaveLength(4);expect(store().undoStack).toHaveLength(0);
  s().submit('SC');t().edit({baseText:'10,20'});s().submitInput('2');expect(t().candidate()).toHaveLength(4);expect(store().undoStack).toHaveLength(0);
});
it('selection sync clears preview in rendered UI before Apply',()=>{
  mount();act(()=>preview());expect(button('Apply transform')).toBeEnabled();act(()=>store().setSelection(['L']));expect(button('Apply transform')).toBeDisabled();expect(t().candidate()).toBeNull();
});
it('transformed ARC remains blocked before export IO with unchanged map',async()=>{
  preview();t().apply();const map=store().entities,io={read:vi.fn(),create:vi.fn()};await expect(exportDxfCopy(null,store().getEntitiesArray(),io)).rejects.toThrow();expect(io.read).not.toHaveBeenCalled();expect(io.create).not.toHaveBeenCalled();expect(store().entities).toBe(map);
});
it('typing a new shared command parameter invalidates the old transform preview before Enter',()=>{
  act(()=>preview());const map=store().entities;fireEvent.change(screen.getByRole('textbox',{name:'CAD command'}),{target:{value:'45'}});expect(t().candidate()).toBeNull();expect(button('Apply transform')).toBeDisabled();expect(store().entities).toBe(map);
});
it('accepting an armed base consumes the next-point snap override',()=>{
  act(()=>{s().start('rotate');s().setSnapOverride('center');t().armPoint('base');s().point({x:10,y:20});});expect(s().getSnapshot().snapOverride).toBeNull();expect(s().getSnapshot().transform?.baseText).toBe('10,20');
});
