import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {ArcEntity} from '../../../lib/dxf-editor/types';
import {useEditorStore} from '../../../lib/dxf-editor/store';
import {createMiniCadSession} from '../session';
import {MiniCadCanvas} from '../MiniCadCanvas';
import {pickEntity,regionEntities} from '../pointerSelection';
import {pointSnap} from '../pointSnap';
import {bindLayerDocument,getLayerDocument} from '../layerDocument';
import {screenToWorld} from '../../../lib/dxf-editor/geometry/geometryUtils';
vi.mock('react-konva',()=>{
  const Container=({children}:any)=><span>{children}</span>;
  const Stroke=(p:any)=>{let arc:any=null;if(p.sceneFunc)p.sceneFunc({beginPath(){},arc:(...args:any[])=>{arc=args;},strokeShape(){}},{});return <span data-testid={p.id??'stroke'} data-arc={JSON.stringify(arc)} data-color={p.stroke} data-dash={JSON.stringify(p.dash)} data-opacity={p.opacity}/>;};
  return {Layer:Container,Group:Container,Rect:Container,RegularPolygon:Container,Line:Stroke,Circle:Stroke,Shape:Stroke,
    Stage:({children,onMouseDown,onMouseMove,onWheel}:any)=>{const event=(e:any)=>({evt:e.nativeEvent,target:{getStage:()=>({getPointerPosition:()=>({x:e.clientX,y:e.clientY})})}});return <div data-testid="stage" onMouseDown={e=>onMouseDown(event(e))} onMouseMove={e=>onMouseMove(event(e))} onWheel={e=>onWheel(event(e))}>{children}</div>;}};
});
const store=()=>useEditorStore.getState();
const arc:ArcEntity={id:'arc',type:'ARC',center:{x:50,y:50},radius:10,startAngle:0,endAngle:1.5*Math.PI,layer:'0',color:'#ffffff',visible:true,locked:false};
beforeEach(()=>{store().reset();store().updateSettings({autoDetectErrors:false,showGrid:false,snapEnabled:false});});afterEach(cleanup);
it.each([[-100,0.000209],[100,0.000171]])('keeps a fitted large drawing anchored during wheel delta %s', (deltaY,expectedZoom)=>{
  store().setEntities([{id:'large',type:'CIRCLE',center:{x:0,y:0},radius:1000000,layer:'0',color:'#ffffff',visible:true,locked:false}]);
  const session=createMiniCadSession();store().setCamera({x:-640/(2*0.00019),y:-480/(2*0.00019),zoom:0.00019});
  render(<MiniCadCanvas session={session} onCursor={()=>{}} onSize={()=>{}}/>);
  const document=store().entities,undo=store().undoStack,redo=store().redoStack,pointer={x:250,y:170},before=screenToWorld(pointer,store().camera,480);
  fireEvent.wheel(screen.getByTestId('stage'),{clientX:pointer.x,clientY:pointer.y,deltaY});
  expect(store().camera.zoom).toBeCloseTo(expectedZoom,12);
  const after=screenToWorld(pointer,store().camera,480);expect(after.x).toBeCloseTo(before.x,7);expect(after.y).toBeCloseTo(before.y,7);
  expect(store().entities).toBe(document);expect(store().undoStack).toBe(undo);expect(store().redoStack).toBe(redo);
});
it('renders an analytical native CCW major arc with exact canvas arc arguments',()=>{
  store().setEntities([arc]);const s=createMiniCadSession();render(<MiniCadCanvas session={s} onCursor={()=>{}} onSize={()=>{}}/>);
  expect(JSON.parse(screen.getByTestId('arc').getAttribute('data-arc')!)).toEqual([50,50,10,0,1.5*Math.PI,false]);
});
it('applies dynamic layer dash/color and lock fade to ARC without flattening stored style',()=>{
  store().setEntities([{...arc,color:'ByLayer'}]);const map=store().entities,doc=getLayerDocument(map),layers=new Map(doc.layers);layers.set('0',{...layers.get('0')!,color:'#ff0000',lineType:'Dashed',locked:true});bindLayerDocument(map,{...doc,layers});
  render(<MiniCadCanvas session={createMiniCadSession()} onCursor={()=>{}} onSize={()=>{}}/>);
  expect(screen.getByTestId('arc')).toHaveAttribute('data-color','#ff0000');expect(screen.getByTestId('arc')).toHaveAttribute('data-opacity','0.4');expect(JSON.parse(screen.getByTestId('arc').getAttribute('data-dash')!)).not.toEqual([]);expect(store().entities.get('arc')!.color).toBe('ByLayer');
});
it('valid typed final preview is analytical; invalid text removes it even with a valid pointer',()=>{
  const s=createMiniCadSession();s.submit('A');s.submit('10,0');s.submit('0,10');render(<MiniCadCanvas session={s} onCursor={()=>{}} onSize={()=>{}}/>);
  act(()=>s.previewInput('-10,0'));expect(screen.getByTestId('curve-preview')).toHaveAttribute('data-arc','[0,0,10,0,3.141592653589793,false]');
  fireEvent.mouseMove(screen.getByTestId('stage'),{clientX:10,clientY:470});act(()=>s.previewInput('20,-10'));act(()=>s.previewInput('NaN,0'));expect(screen.queryByTestId('curve-preview')).not.toBeInTheDocument();expect(store().entities.size).toBe(0);
});
it('canvas points commit a circle diameter in WCS and clear curve transient',()=>{
  const s=createMiniCadSession();s.submit('C2P');store().setCamera({x:0,y:0,zoom:10});render(<MiniCadCanvas session={s} onCursor={()=>{}} onSize={()=>{}}/>);
  for(const x of [100,300])fireEvent.mouseDown(screen.getByTestId('stage'),{button:0,clientX:x,clientY:280});
  expect(store().getEntitiesArray()[0]).toMatchObject({type:'CIRCLE',center:{x:20,y:20},radius:10});expect(store().undoStack).toHaveLength(1);expect(s.getSnapshot().points).toEqual([]);
});
it('clearing typed text or Back does not revive a pointer from an older curve state',()=>{
  const s=createMiniCadSession();s.submit('A');s.submit('10,0');s.submit('0,10');render(<MiniCadCanvas session={s} onCursor={()=>{}} onSize={()=>{}}/>);
  fireEvent.mouseMove(screen.getByTestId('stage'),{clientX:0,clientY:480});expect(screen.queryByTestId('curve-preview')).toBeInTheDocument();
  act(()=>s.previewInput('-10,0'));act(()=>s.previewInput(''));expect(screen.queryByTestId('curve-preview')).not.toBeInTheDocument();
  fireEvent.mouseMove(screen.getByTestId('stage'),{clientX:0,clientY:480});expect(screen.queryByTestId('curve-preview')).toBeInTheDocument();
  act(()=>s.previewInput('-10,0'));act(()=>s.backCurve());expect(screen.queryByTestId('curve-preview')).not.toBeInTheDocument();
});
it('stroke pick includes major locus, excludes its missing quadrant and respects endpoint distance',()=>{
  expect(pickEntity([arc],{x:40,y:50},10)).toBe('arc');expect(pickEntity([arc],{x:50,y:60},10)).toBe('arc');expect(pickEntity([arc],{x:50+Math.SQRT1_2*10,y:50-Math.SQRT1_2*10},10)).toBeNull();
  expect(pickEntity([arc],{x:60.5,y:50},10)).toBe('arc');expect(pickEntity([arc],{x:60.7,y:50},10)).toBeNull();
});
it('window uses arc extrema, crossing intersects only actual arc strokes',()=>{
  const minor={...arc,endAngle:Math.PI/2};
  expect(regionEntities([minor],{x:49,y:49},{x:61,y:61})).toEqual(['arc']);expect(regionEntities([arc],{x:49,y:49},{x:61,y:61})).toEqual([]);
  expect(regionEntities([arc],{x:51,y:59},{x:49,y:61})).toEqual(['arc']);expect(regionEntities([arc],{x:58,y:42},{x:56,y:44})).toEqual([]);expect(regionEntities([arc],{x:51,y:49},{x:49,y:51})).toEqual([]);
});
it('ARC snaps to native endpoints, arc midpoint and center within eight CSS pixels',()=>{
  expect(pointSnap({x:60,y:50},[arc],10,['endpoint'])?.point).toEqual({x:60,y:50});expect(pointSnap({x:50,y:40},[arc],10,['endpoint'])?.point.x).toBeCloseTo(50);
  const m={x:50-Math.SQRT1_2*10,y:50+Math.SQRT1_2*10};expect(pointSnap(m,[arc],10,['midpoint'])?.type).toBe('midpoint');expect(pointSnap({x:50.7,y:50},[arc],10,['center'])?.type).toBe('center');expect(pointSnap({x:50.9,y:50},[arc],10,['center'])).toBeNull();
  expect(pointSnap(m,[{...arc,visible:false}],10,['midpoint','center','endpoint'])).toBeNull();
});
