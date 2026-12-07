import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {useEditorStore} from '../../../lib/dxf-editor/store';
import {createMiniCadSession} from '../session';
import * as cad from '../workspaceSession';
import MiniCad from '../../../pages/MiniCad';

vi.mock('react-konva',()=>{
  const Shape=({children}:any)=><span>{children}</span>;
  return {Stage:({children,onMouseDown,onMouseMove}:any)=>{
    const event=(e:any)=>({evt:e.nativeEvent,target:{getStage:()=>({getPointerPosition:()=>({x:e.clientX,y:e.clientY})})}});
    return <div data-testid="stage" onMouseDown={e=>onMouseDown(event(e))} onMouseMove={e=>onMouseMove(event(e))}>{children}</div>;
  },Layer:Shape,Group:Shape,Rect:Shape,RegularPolygon:Shape,
  Line:(props:any)=><span data-testid={props.stroke==='#ffcf65'?'precision-ghost':undefined} data-points={JSON.stringify(props.points)}/>,Circle:Shape};
});
const store=()=>useEditorStore.getState();
beforeEach(()=>{
  store().reset();cad.resetCadDrawing();
  // The legacy reset keeps the tab controller; precision is intentionally session-local.
  const session=cad.getCadWorkspace().controller,direction=session.getSnapshot().precision.direction;
  if(direction!=='none')session.toggleDirection(direction);
  session.setGridSnap(false);
});
afterEach(cleanup);
const mount=()=>render(<MemoryRouter><MiniCad/></MemoryRouter>);
const input=()=>screen.getByRole('textbox',{name:'CAD command'});
function enter(text:string){fireEvent.change(input(),{target:{value:text}});fireEvent.submit(input().closest('form')!);}

it('keeps Ortho and Polar90 mutually exclusive, permits both off and retains document/Redo exactly',()=>{
  const s=createMiniCadSession();['CIRCLE','0,0','5'].forEach(s.submit);s.undo();
  const {entities,undoStack,redoStack}=store();
  s.toggleDirection('ortho');expect(s.getSnapshot().precision.direction).toBe('ortho');
  s.toggleDirection('polar');expect(s.getSnapshot().precision.direction).toBe('polar');
  s.toggleDirection('polar');expect(s.getSnapshot().precision.direction).toBe('none');
  s.setGridSnap(true);store().updateSettings({showGrid:false});
  expect(s.getSnapshot().precision.gridSnap).toBe(true);expect(store().settings.showGrid).toBe(false);
  expect(store().entities).toBe(entities);expect(store().undoStack).toBe(undoStack);expect(store().redoStack).toBe(redoStack);
  s.redo();expect(store().entities.size).toBe(1);
});

it.each(['ortho','polar'] as const)('projects %s through the actual accepted base with stable nearest-axis tie and signs',mode=>{
  const s=createMiniCadSession();s.start('line');s.point({x:10,y:20});s.toggleDirection(mode);
  expect(s.pointerPoint({x:32,y:27})).toEqual({x:32,y:20});
  expect(s.pointerPoint({x:13,y:-15})).toEqual({x:10,y:-15});
  expect(s.pointerPoint({x:0,y:10})).toEqual({x:0,y:20});
  s.point({x:32,y:20});expect(s.pointerPoint({x:35,y:50})).toEqual({x:32,y:50});
});

it('uses fixed WCS Grid Snap independently of displayed grid and applies direction after grid',()=>{
  const s=createMiniCadSession();store().updateSettings({showGrid:false,gridSize:10});s.setGridSnap(true);s.start('line');
  expect(s.pointerPoint({x:13,y:26})).toEqual({x:10,y:30});
  s.point({x:3,y:7});s.toggleDirection('ortho');expect(s.pointerPoint({x:31,y:14})).toEqual({x:30,y:7});
  store().setCamera({zoom:0.01});expect(s.pointerPoint({x:31,y:14})).toEqual({x:30,y:7});
});

it('gives an acquired object snap priority over grid/direction and keeps explicit override alive until accepted/canceled',()=>{
  const s=createMiniCadSession();store().setCamera({zoom:4});store().setEntities([{id:'target',type:'LINE',layer:'0',color:'#fff',visible:true,locked:false,start:{x:13,y:26},end:{x:50,y:26}}]);
  s.start('line');s.point({x:0,y:0});s.setGridSnap(true);s.toggleDirection('ortho');
  expect(s.pointerPoint({x:13.5,y:26.5})).toEqual({x:13,y:26});
  s.setSnapOverride('center');expect(s.pointerPoint({x:13.5,y:26.5})).toBeNull();
  expect(s.getSnapshot().snapOverride).toBe('center');s.escape();expect(s.getSnapshot().snapOverride).toBeNull();
});

it('never constrains typed absolute/relative/polar coordinates or creates history on settings changes',()=>{
  const s=createMiniCadSession();s.start('line');s.point({x:10,y:20});s.setGridSnap(true);s.toggleDirection('ortho');
  for(const [text,point] of [['13,27',{x:13,y:27}],['@5,-2',{x:15,y:18}],['@10<90',{x:10,y:30}]] as const){s.previewInput(text);expect(s.getInputCandidate()?.point.x).toBeCloseTo(point.x,12);expect(s.getInputCandidate()?.point.y).toBeCloseTo(point.y,12);}
  s.acceptInput();expect(store().getEntitiesArray()[0]).toMatchObject({end:{x:10,y:30}});
  expect(store().undoStack).toHaveLength(1);
});

it('retains an explicit typed candidate while pointer modes change',()=>{
  const s=createMiniCadSession();s.start('line');s.point({x:10,y:20});s.previewInput('13,27');
  const candidate=s.getInputCandidate();s.toggleDirection('ortho');s.setGridSnap(true);
  expect(s.getInputCandidate()).toBe(candidate);s.acceptInput();
  expect(store().getEntitiesArray()[0]).toMatchObject({end:{x:13,y:27}});
});

it('has no directional base on first point and never acquires outside an actual point prompt',()=>{
  const s=createMiniCadSession();s.toggleDirection('ortho');expect(s.pointerPoint({x:13,y:27})).toBeNull();
  s.start('line');expect(s.pointerPoint({x:13,y:27})).toEqual({x:13,y:27});
  s.start('rotate');expect(s.pointerPoint({x:13,y:27})).toBeNull();expect(s.snapAt({x:0,y:0})).toBeNull();
  s.transform.armPoint('base');expect(s.pointerPoint({x:13,y:27})).toEqual({x:13,y:27});
});

it('uses Mirror axis base rather than unrelated Draw points for pointer direction',()=>{
  const s=createMiniCadSession();s.start('mirror');s.toggleDirection('ortho');s.transform.edit({baseText:'17,23'});s.transform.armPoint('axis');
  expect(s.pointerPoint({x:20,y:40})).toEqual({x:17,y:40});
});

it('rejects invalid pointer/grid state without emitting nonfinite or out-of-range coordinates',()=>{
  const s=createMiniCadSession();s.start('line');s.setGridSnap(true);
  for(const p of [{x:NaN,y:0},{x:Infinity,y:0},{x:1000001,y:0}])expect(s.pointerPoint(p)).toBeNull();
  for(const gridSize of [0,-1,NaN,Infinity]){store().updateSettings({gridSize});expect(s.pointerPoint({x:13,y:27})).toBeNull();}
});

it('retains per-tab precision, initializes new tabs off and does not put precision into document history',()=>{
  const detach=cad.attachCadWorkspace();try{const a=cad.getCadWorkspace();a.controller.toggleDirection('ortho');a.controller.setGridSnap(true);
    const b=cad.createCadDrawing();expect(cad.getCadWorkspace().controller.getSnapshot().precision).toEqual({direction:'none',gridSnap:false});
    cad.getCadWorkspace().controller.toggleDirection('polar');cad.switchCadDrawing(a.id);expect(a.controller.getSnapshot().precision).toEqual({direction:'ortho',gridSnap:true});
    expect(cad.cadIsDirty()).toBe(false);expect(store().undoStack).toHaveLength(0);cad.switchCadDrawing(b);expect(cad.getCadWorkspace().controller.getSnapshot().precision.direction).toBe('polar');
  }finally{detach();}
});

it('routes canvas cursor, ghost and accepted LINE endpoint through the same Ortho acquisition',()=>{
  mount();enter('LINE');enter('10,20');fireEvent.click(screen.getByRole('button',{name:'Ortho'}));
  // Initial camera(-20,-20,4), stage height480: pointer(200,292) is WCS(30,27).
  fireEvent.mouseMove(screen.getByTestId('stage'),{clientX:200,clientY:292});
  expect(screen.getByTestId('precision-ghost')).toHaveAttribute('data-points','[10,20,30,20]');
  fireEvent.mouseDown(screen.getByTestId('stage'),{button:0,clientX:200,clientY:292});
  expect(store().getEntitiesArray()[0]).toMatchObject({start:{x:10,y:20},end:{x:30,y:20}});
});

it('updates displayed coordinates when a precision mode changes under a stationary pointer',()=>{
  mount();enter('LINE');enter('10,20');
  fireEvent.mouseMove(screen.getByTestId('stage'),{clientX:200,clientY:292});
  expect(screen.getByText(/X: 30.*Y: 27/)).toBeInTheDocument();
  fireEvent.keyDown(input(),{key:'F8'});
  expect(screen.getByTestId('precision-ghost')).toHaveAttribute('data-points','[10,20,30,20]');
  expect(screen.getByText(/X: 30.*Y: 20/)).toBeInTheDocument();
});

it('uses guarded F3/F7/F8/F9/F10 shortcuts even with command focus; settings Cancel preserves state',()=>{
  mount();input().focus();
  fireEvent.keyDown(input(),{key:'F8'});expect(screen.getByRole('button',{name:'Ortho'})).toHaveAttribute('aria-pressed','true');
  fireEvent.keyDown(input(),{key:'F8',repeat:true});fireEvent.keyDown(input(),{key:'F10',ctrlKey:true});
  expect(screen.getByRole('button',{name:'Ortho'})).toHaveAttribute('aria-pressed','true');
  fireEvent.keyDown(input(),{key:'F10'});expect(screen.getByRole('button',{name:'Polar 90°'})).toHaveAttribute('aria-pressed','true');expect(screen.getByRole('button',{name:'Ortho'})).toHaveAttribute('aria-pressed','false');
  fireEvent.keyDown(input(),{key:'F9'});expect(screen.getByRole('button',{name:'Grid Snap'})).toHaveAttribute('aria-pressed','true');
  fireEvent.keyDown(input(),{key:'F3'});expect(screen.getByRole('button',{name:'OSNAP'})).toHaveAttribute('aria-pressed','false');
  fireEvent.keyDown(input(),{key:'F7'});expect(screen.getByRole('button',{name:'Grid'})).toHaveAttribute('aria-pressed','false');
  fireEvent.click(screen.getByRole('button',{name:'Object snap settings'}));fireEvent.keyDown(screen.getByRole('dialog'),{key:'F8'});
  fireEvent.click(screen.getByRole('button',{name:'Cancel'}));expect(screen.getByRole('button',{name:'Polar 90°'})).toHaveAttribute('aria-pressed','true');
  expect(store().undoStack).toHaveLength(0);
});

it('does not accept a free canvas point when a one-shot override lacks a candidate; typed input still works',()=>{
  mount();enter('LINE');enter('10,20');act(()=>cad.getCadWorkspace().controller.setSnapOverride('center'));
  fireEvent.mouseDown(screen.getByTestId('stage'),{button:0,clientX:200,clientY:292});
  expect(store().entities.size).toBe(0);expect(cad.getCadWorkspace().controller.getSnapshot().snapOverride).toBe('center');
  enter('30,27');expect(store().getEntitiesArray()[0]).toMatchObject({end:{x:30,y:27}});
});
