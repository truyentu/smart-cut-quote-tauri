import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {webcrypto} from 'node:crypto';
import {useEditorStore} from '../../../lib/dxf-editor/store';
import {createMiniCadSession} from '../session';
import {resetCadDrawing,getCadWorkspace,cadIsDirty} from '../workspaceSession';
import {applyProperties,createLayer,getLayerDocument,makeCurrent,entityEditable} from '../layerDocument';
import {exportDxfCopy} from '../dxfFileSession';
import MiniCad from '../../../pages/MiniCad';
vi.stubGlobal('crypto',webcrypto);
vi.mock('react-konva',()=>{const Shape=({children}:any)=><span>{children}</span>;return {Stage:Shape,Layer:Shape,Group:Shape,Rect:Shape,RegularPolygon:Shape,Line:Shape,Circle:Shape,Shape};});
const store=()=>useEditorStore.getState(),session=()=>getCadWorkspace().controller;
const field=()=>screen.getByRole('textbox',{name:'CAD command'});
const type=(s:string)=>fireEvent.change(field(),{target:{value:s}});
const enter=(s:string)=>{type(s);fireEvent.submit(field().closest('form')!);};
function mount(){render(<MemoryRouter><MiniCad/></MemoryRouter>);}
beforeEach(()=>{store().reset();resetCadDrawing();store().updateSettings({autoDetectErrors:false});});afterEach(cleanup);
it.each([['ARC','ARC',3],['A','ARC',3],['C2P','CIRCLE',2],['C3P','CIRCLE',3]] as const)('%s commits exactly one analytical %s then idles', (alias,kind,count)=>{
  mount();enter(alias);enter('10,0');enter('0,10');expect(store().entities.size).toBe(count===2?1:0);if(count===3)enter('-10,0');
  expect(store().entities.size).toBe(1);expect(store().undoStack).toHaveLength(1);expect(store().getEntitiesArray()[0].type).toBe(kind);expect(session().getSnapshot().tool).toBe('select');expect(cadIsDirty()).toBe(true);
  const e=store().getEntitiesArray()[0];fireEvent.click(screen.getByRole('button',{name:'Undo'}));expect(cadIsDirty()).toBe(false);fireEvent.click(screen.getByRole('button',{name:'Redo'}));expect(store().entities.get(e.id)).toEqual(e);
});
it('invalid final input keeps accepted points and removes candidate without document/history/dirty changes',()=>{
  mount();enter('ARC');enter('0,0');enter('10,0');const map=store().entities,undo=store().undoStack;
  for(const invalid of ['20,0','0,0','NaN,1','1000001,0','5,0.00000001']){
    type('10,10');expect(session().getInputCandidate()).not.toBeNull();type(invalid);expect(session().getInputCandidate()).toBeNull();fireEvent.submit(field().closest('form')!);
    expect(session().getSnapshot().points).toEqual([{x:0,y:0},{x:10,y:0}]);expect(store().entities).toBe(map);expect(store().undoStack).toBe(undo);expect(cadIsDirty()).toBe(false);
  }
  enter('10,10');expect(store().entities.size).toBe(1);
});
it('relative/polar base is last accepted point and Back removes candidate before accepted point',()=>{
  mount();enter('C3P');enter('10,20');type('@10<90');expect(session().getInputCandidate()?.point).toEqual({x:10,y:30});
  fireEvent.click(screen.getByRole('button',{name:'Curve Back'}));expect(session().getSnapshot().points).toEqual([{x:10,y:20}]);expect(field()).toHaveValue('');
  enter('@10,0');type('@0,10');expect(session().getInputCandidate()?.point).toEqual({x:20,y:30});
  fireEvent.click(screen.getByRole('button',{name:'Curve Back'}));fireEvent.click(screen.getByRole('button',{name:'Curve Back'}));expect(session().getSnapshot().points).toEqual([{x:10,y:20}]);expect(store().undoStack).toHaveLength(0);
});
it.each(['Escape','Undo','switch'] as const)('%s clears the entire active curve even with typed preview and preserves Redo',how=>{
  mount();enter('C2P');enter('0,0');enter('10,0');enter('UNDO');const redo=store().redoStack,map=store().entities;
  enter('ARC');enter('0,0');enter('10,0');type('10,10');
  if(how==='Escape')fireEvent.keyDown(field(),{key:'Escape'});else if(how==='Undo')fireEvent.keyDown(field(),{key:'z',ctrlKey:true});else fireEvent.click(screen.getByRole('button',{name:/Line$/}));
  expect(session().getSnapshot().points).toEqual([]);expect(session().getSnapshot().inputText).toBe('');expect(store().entities).toBe(map);expect(store().redoStack).toBe(redo);expect(cadIsDirty()).toBe(false);
  if(how!=='switch')expect(session().getSnapshot().tool).toBe('select');
});
it('Redo refuses active curve, rejected/canceled inputs preserve branch, a new commit clears it',()=>{
  const s=createMiniCadSession();s.submit('C2P');s.submit('0,0');s.submit('10,0');s.undo();const redo=store().redoStack;
  s.submit('A');s.submit('0,0');s.submit('10,0');s.previewInput('10,10');s.redo();expect(s.getInputCandidate()).not.toBeNull();expect(store().redoStack).toBe(redo);
  s.submit('20,0');s.cancel();expect(store().redoStack).toBe(redo);s.redo();expect(store().entities.size).toBe(1);s.undo();
  s.submit('C3P');['10,0','0,10','-10,0'].forEach(s.submit);expect(store().redoStack).toHaveLength(0);
});
it('stale document revision invalidates candidate and prevents reusing accepted curve points',()=>{
  const s=createMiniCadSession();s.submit('A');s.submit('0,0');s.submit('10,0');s.previewInput('10,10');store().setEntities([]);const map=store().entities;
  expect(s.getInputCandidate()).toBeNull();s.acceptInput();s.point({x:10,y:10});s.previewInput('10,10');expect(s.getInputCandidate()).toBeNull();expect(store().entities).toBe(map);expect(store().undoStack).toHaveLength(0);
});
it('curve creation consumes current layer/defaults and history retains signed command metadata',()=>{
  let map=createLayer(store().entities,'CUT',{color:'#ff0000'}),id=[...getLayerDocument(map).layers.keys()].find(k=>k!=='0')!;
  map=applyProperties(makeCurrent(map,id),[],{color:'ByLayer',lineType:'Dashed',lineWeight:'0.50'});useEditorStore.setState({entities:map});
  const s=createMiniCadSession();s.submit('A');['10,0','0,-10','0,10'].forEach(s.submit);const entity=store().getEntitiesArray()[0];
  expect(entity).toMatchObject({type:'ARC',layer:id,color:'ByLayer',lineType:'Dashed',lineWeight:'0.50'});expect(entityEditable(entity,getLayerDocument(store().entities))).toBe(false);
  expect((store().undoStack[0] as any).curveInput).toMatchObject({method:'arc3p',points:[{x:10,y:0},{x:0,y:-10},{x:0,y:10}],signedSweep:-1.5*Math.PI});
  s.undo();expect(getLayerDocument(store().entities).current).toBe(id);s.redo();expect(store().entities.get(entity.id)).toEqual(entity);
});
it('Arc and Circle method toolbar plus left form share candidate and confirmation',()=>{
  mount();fireEvent.click(screen.getByRole('button',{name:/Arc$/}));expect(screen.getByRole('region',{name:'Draw curve'})).toBeInTheDocument();
  const input=screen.getByRole('textbox',{name:'Curve point (mm)'});fireEvent.change(input,{target:{value:'10,0'}});expect(field()).toHaveValue('10,0');
  fireEvent.click(screen.getByRole('button',{name:'Preview curve point'}));fireEvent.click(screen.getByRole('button',{name:'Accept curve point'}));expect(session().getSnapshot().points).toEqual([{x:10,y:0}]);
  fireEvent.click(screen.getByRole('button',{name:'Cancel curve'}));expect(screen.queryByRole('region',{name:'Draw curve'})).not.toBeInTheDocument();expect(store().undoStack).toHaveLength(0);
  fireEvent.change(screen.getByRole('combobox',{name:'Circle method'}),{target:{value:'circle2p'}});expect(session().getSnapshot().tool).toBe('circle2p');
});
it('exports and verifies analytical ARC while preserving the in-memory document',async()=>{
  const s=createMiniCadSession();s.submit('A');['10,0','0,10','-10,0'].forEach(s.submit);const map=store().entities;let content='';
  const io={read:vi.fn(async()=>content),create:vi.fn(async(_id:string,text:string)=>{content=text;return{path:'arc-copy.dxf',content};})};
  const copy=await exportDxfCopy(null,store().getEntitiesArray(),io);expect(copy.path).toBe('arc-copy.dxf');expect(copy.content).toContain('AcDbArc');expect(store().entities).toBe(map);
});
it('selected Arc inspector reports center, radius and native CCW angles read-only',()=>{
  mount();enter('A');['10,0','0,-10','0,10'].forEach(enter);act(()=>store().setSelection([store().getEntitiesArray()[0].id]));
  expect(screen.getByText('Native CCW')).toBeInTheDocument();expect(screen.getByText('90° → 0°')).toBeInTheDocument();expect(screen.getByText('270°')).toBeInTheDocument();expect(screen.getByRole('button',{name:'Apply properties'})).toBeDisabled();
});
it('a tool switch that cannot start still discards the whole curve buffer',()=>{
  const s=createMiniCadSession();s.submit('A');s.submit('10,0');s.submit('0,10');s.previewInput('-10,0');const map=store().entities;
  s.start('move');expect(s.getSnapshot().points).toEqual([]);expect(s.getSnapshot().tool).toBe('select');expect(s.getSnapshot().inputText).toBe('');expect(store().entities).toBe(map);expect(store().undoStack).toHaveLength(0);
});
