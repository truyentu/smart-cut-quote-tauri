import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {webcrypto} from 'node:crypto';
import {useEditorStore} from '../../../lib/dxf-editor/store';
import {createMiniCadSession} from '../session';
import {MiniCadCanvas} from '../MiniCadCanvas';
import {createLayer,applyProperties,editLayer,resolveStyle,getLayerDocument} from '../layerDocument';
vi.stubGlobal('crypto',webcrypto);
vi.mock('react-konva',()=>{
  const Shape=({children}:any)=><span>{children}</span>;
  const Stroke=(p:any)=><span data-testid={p.id??'overlay'} data-stroke={p.stroke} data-opacity={p.opacity} data-width={p.strokeWidth} data-dash={JSON.stringify(p.dash)}/>;
  return {Layer:Shape,Group:Shape,Rect:Shape,RegularPolygon:Shape,Line:Stroke,Circle:Stroke,
    Stage:({children,onMouseDown}:any)=><div data-testid="stage" onMouseDown={e=>onMouseDown({evt:e.nativeEvent,target:{getStage:()=>({getPointerPosition:()=>({x:e.clientX,y:e.clientY})})}})}>{children}</div>};
});
const store=()=>useEditorStore.getState();
beforeEach(()=>{store().reset();store().updateSettings({autoDetectErrors:false,showGrid:false});});afterEach(cleanup);
function mount(){
  store().setEntities([{id:'a',type:'LINE',start:{x:0,y:20},end:{x:100,y:20},layer:'0',color:'#ffffff',visible:true,locked:false}]);
  let map=createLayer(store().entities,'CUT',{color:'#00ff00',lineType:'Dashed',lineWeight:'0.50'});const id=[...getLayerDocument(map).layers.values()].find(l=>l.name==='CUT')!.id;
  map=applyProperties(map,['a'],{layer:id,color:'ByLayer',lineType:'ByLayer',lineWeight:'ByLayer'});useEditorStore.setState({entities:map});store().setCamera({x:0,y:0,zoom:10});
  const session=createMiniCadSession();render(<MiniCadCanvas session={session} onCursor={()=>{}} onSize={()=>{}}/>);return {session,id};
}
function pick(){fireEvent.mouseDown(screen.getByTestId('stage'),{button:0,clientX:500,clientY:280});}
it('renders dynamic ByLayer color, loaded dash and view-only lineweight',()=>{
  const {session,id}=mount();expect(screen.getByTestId('a')).toHaveAttribute('data-stroke','#00ff00');expect(JSON.parse(screen.getByTestId('a').getAttribute('data-dash')!)).not.toEqual([]);
  expect(screen.getByTestId('a')).toHaveAttribute('data-width','0.1');const map=store().entities;act(()=>session.layers.displayWeight(true));expect(screen.getByTestId('a')).toHaveAttribute('data-width','0.5');expect(store().entities).toBe(map);
  act(()=>useEditorStore.setState({entities:editLayer(store().entities,id,{color:'#0000ff'})}));expect(screen.getByTestId('a')).toHaveAttribute('data-stroke','#0000ff');expect(store().entities.get('a')!.color).toBe('ByLayer');
});
it.each(['on','frozen'] as const)('hidden %s layer neither renders, picks nor snaps',key=>{
  const {session,id}=mount();act(()=>useEditorStore.setState({entities:editLayer(store().entities,id,{[key]:key==='frozen'})}));
  expect(screen.queryByTestId('a')).not.toBeInTheDocument();pick();expect(store().selectedIds.size).toBe(0);act(()=>session.start('line'));expect(session.snapAt({x:0,y:20})).toBeNull();
});
it('locked layer stays visible and faded, permits inspection and rejects document writes',()=>{
  const {session,id}=mount();act(()=>useEditorStore.setState({entities:editLayer(store().entities,id,{locked:true})}));expect(screen.getByTestId('a')).toHaveAttribute('data-opacity','0.4');pick();expect(store().selectedIds.has('a')).toBe(true);const map=store().entities;act(()=>session.deleteSelection());expect(store().entities).toBe(map);
});
it('Modify keeps raw ByLayer style through offset and atomic UndoRedo',()=>{
  const {session}=mount();act(()=>{session.start('offset');session.modify.edit({targetId:'a',distanceText:'10',pickText:'50,40'});session.modify.preview();session.modify.accept();session.cancel();});
  const added=[...store().entities.values()].find(e=>e.id!=='a')!;expect(added.color).toBe('ByLayer');expect(resolveStyle(added,getLayerDocument(store().entities)).color).toBe('#00ff00');
  act(()=>session.undo());expect(store().entities.size).toBe(1);act(()=>session.redo());expect(store().entities.get(added.id)).toEqual(added);expect(resolveStyle(added,getLayerDocument(store().entities)).color).toBe('#00ff00');
});
