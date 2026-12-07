import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {useEditorStore} from '../../../lib/dxf-editor/store';
import {createMiniCadSession} from '../session';
import {MiniCadCanvas} from '../MiniCadCanvas';
vi.mock('react-konva',()=>{
  const Container=({children}:any)=><span>{children}</span>;
  const Stroke=(p:any)=><span data-testid={p.id??'stroke'} data-color={p.stroke} data-dash={JSON.stringify(p.dash)} data-points={JSON.stringify(p.points)} data-x={p.x} data-y={p.y}/>;
  return {Layer:Container,Group:Container,Rect:Container,RegularPolygon:Container,Line:Stroke,Circle:Stroke,Shape:Stroke,
    Stage:({children,onMouseDown,onMouseMove,onMouseUp,onWheel}:any)=>{const ev=(e:any)=>({evt:e.nativeEvent,target:{getStage:()=>({getPointerPosition:()=>({x:e.clientX,y:e.clientY})})}});return <div data-testid="stage" onMouseDown={e=>onMouseDown(ev(e))} onMouseMove={e=>onMouseMove(ev(e))} onMouseUp={e=>onMouseUp(ev(e))} onWheel={e=>onWheel(ev(e))}>{children}</div>;}};
});
const store=()=>useEditorStore.getState();
beforeEach(()=>{store().reset();store().updateSettings({autoDetectErrors:false,showGrid:false,snapEnabled:false});store().setEntities([{id:'L',type:'LINE',start:{x:12,y:20},end:{x:14,y:20},layer:'0',color:'#ffffff',visible:true,locked:false}]);store().setCamera({x:0,y:0,zoom:10});});afterEach(cleanup);
function setup(){const s=createMiniCadSession();s.start('rotate');render(<MiniCadCanvas session={s} onCursor={()=>{}} onSize={()=>{}}/>);return s;}
it('draws dashed yellow candidate and blue source without changing stored geometry/style',()=>{
  store().setSelection(['L']);const s=setup(),map=store().entities;act(()=>{s.transform.edit({baseText:'10,20',valueText:'90'});s.transform.preview();});
  expect(screen.getByTestId('L')).toHaveAttribute('data-color','#0066FF');expect(screen.getByTestId('transform-preview-L')).toHaveAttribute('data-color','#ffcf65');expect(JSON.parse(screen.getByTestId('transform-preview-L').getAttribute('data-dash')!)).toEqual([.5,.3]);expect(store().entities).toBe(map);
});
it('allows hit and region selection after command start when point acquisition is idle',()=>{
  const s=setup(),stage=screen.getByTestId('stage');fireEvent.mouseDown(stage,{button:0,clientX:130,clientY:280});expect(store().selectedIds.has('L')).toBe(true);
  act(()=>store().setSelection([]));fireEvent.mouseDown(stage,{button:0,clientX:110,clientY:290});fireEvent.mouseMove(stage,{clientX:150,clientY:270});fireEvent.mouseUp(stage,{button:0,clientX:150,clientY:270});expect(store().selectedIds.has('L')).toBe(true);expect(s.getSnapshot().tool).toBe('rotate');
});
it('acquires base using existing endpoint snap, then returns to object selection',()=>{
  const s=setup();act(()=>{store().updateSettings({snapEnabled:true});s.transform.armPoint('base');});fireEvent.mouseDown(screen.getByTestId('stage'),{button:0,clientX:121,clientY:280});expect(s.getSnapshot().transform).toMatchObject({baseText:'12,20',pointTarget:null});expect(store().selectedIds.size).toBe(0);
  fireEvent.mouseDown(screen.getByTestId('stage'),{button:0,clientX:130,clientY:280});expect(store().selectedIds.has('L')).toBe(true);
});
it('shows base and mirror axis guides and removes candidate after selection change',()=>{
  const s=setup();act(()=>{store().setSelection(['L']);s.start('mirror');s.transform.edit({baseText:'10,20',axisText:'10,30'});s.transform.preview();});expect(screen.getByTestId('transform-base')).toBeInTheDocument();expect(screen.getByTestId('transform-axis')).toHaveAttribute('data-points','[10,20,10,30]');
  act(()=>store().setSelection([]));expect(screen.queryByTestId('transform-preview-L')).not.toBeInTheDocument();
});
it('confirmation blocks canvas hit/window/point and camera mutations',()=>{
  const s=setup();act(()=>{store().setSelection(['L']);s.start('mirror');s.transform.edit({baseText:'10,20',axisText:'10,30',eraseSource:true});s.transform.preview();s.transform.apply();});const camera=store().camera,selection=store().selectedIds;
  fireEvent.mouseDown(screen.getByTestId('stage'),{button:0,clientX:0,clientY:0});fireEvent.mouseMove(screen.getByTestId('stage'),{clientX:200,clientY:400});fireEvent.mouseUp(screen.getByTestId('stage'),{button:0,clientX:200,clientY:400});fireEvent.wheel(screen.getByTestId('stage'),{deltaY:100,clientX:100,clientY:100});expect(store().selectedIds).toBe(selection);expect(store().camera).toBe(camera);expect(s.getSnapshot().selectionBox).toBeNull();
});
