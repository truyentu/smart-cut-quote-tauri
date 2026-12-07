import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import type { CADEntity, LineEntity } from '../../../lib/dxf-editor/types';
import { createMiniCadSession } from '../session';
import { MiniCadCanvas } from '../MiniCadCanvas';

// Replace rendering only; exercise the production canvas pointer routing and overlays.
vi.mock('react-konva', () => {
  const Shape = ({children}:any) => <span>{children}</span>;
  return {Layer:Shape,Group:Shape,Rect:Shape,RegularPolygon:Shape,
    Stage:({children,onMouseDown,onMouseMove}:any) => {
      const event = (e:any) => ({evt:e.nativeEvent,target:{getStage:() => ({getPointerPosition:() => ({x:e.clientX,y:e.clientY})})}});
      return <div data-testid="stage" onMouseDown={e => onMouseDown(event(e))} onMouseMove={e => onMouseMove(event(e))}>{children}</div>;
    },
    Line:(p:any) => <span data-testid="line-shape" data-stroke={p.stroke} data-points={JSON.stringify(p.points)}/>,
    Circle:(p:any) => <span data-testid="circle-shape" data-stroke={p.stroke} data-radius={p.radius}/>,
  };
});
const store = () => useEditorStore.getState();
const line = (id:string,x1:number,y1:number,x2:number,y2:number):LineEntity => ({id,type:'LINE',start:{x:x1,y:y1},end:{x:x2,y:y2},layer:'0',color:'#fff',visible:true,locked:false});
const t = line('T1',20,90,150,90), b1 = line('B1',65,65,65,115), b2 = line('B2',115,65,115,115);
function mount(entities:CADEntity[] = [t,b1,b2]) {
  store().setEntities(entities); store().setCamera({x:0,y:0,zoom:1});
  const session = createMiniCadSession(); render(<MiniCadCanvas session={session} onCursor={() => {}} onSize={() => {}}/>); return session;
}
function pick(x:number,y:number) { fireEvent.mouseDown(screen.getByTestId('stage'),{button:0,clientX:x,clientY:480-y}); }
const strokes = (color:string) => screen.getAllByTestId('line-shape').filter(e => e.getAttribute('data-stroke') === color);
beforeEach(() => store().reset()); afterEach(cleanup);

it('acquires raw remove pick on target and draws red removal/yellow complements without mutation', () => {
  const session = mount(); act(() => session.start('trim')); const original = store().entities;
  pick(90,90);
  expect(session.getSnapshot().modify?.targetId).toBe('T1'); expect(session.modify.candidate()?.result).toHaveLength(2);
  expect(strokes('#ef7777')).toHaveLength(1); expect(strokes('#ffcf65')).toHaveLength(2);
  expect(strokes('#ef7777')[0]).toHaveAttribute('data-points',JSON.stringify([65,90,115,90]));
  expect(store().entities).toBe(original); expect(store().undoStack).toHaveLength(0);
});
it('canvas collects explicit boundaries before target, then blue boundaries remain after accepting', () => {
  const session = mount(); act(() => { session.start('trim'); session.modify.setMode('explicit'); });
  pick(65,70); pick(115,70); expect(session.getSnapshot().modify?.boundaryIds).toEqual(['B1','B2']);
  expect(store().selectedIds.size).toBe(0);
  act(() => session.modify.acceptBoundaries()); expect(strokes('#65b4ff')).toHaveLength(2);
  pick(90,90); expect(session.modify.candidate()?.result).toHaveLength(2);
});
it('does not snap remove pick onto a boundary crossing, and invalid replacement removes all ghosts', () => {
  const session = mount(); act(() => session.start('trim'));
  // Raw66 is >0.5mm away from cut65. Endpoint/Midpoint snap would otherwise move it to65.
  pick(66,90); expect(session.modify.candidate()).not.toBeNull(); expect(session.getSnapshot().modify?.pickText).toBe('66,90');
  pick(65,90); expect(session.modify.candidate()).toBeNull(); expect(strokes('#ef7777')).toHaveLength(0); expect(strokes('#ffcf65')).toHaveLength(0);
});
it('selects source then accepts an off-source side pick for Offset, with no premature transaction', () => {
  const session = mount([t]); act(() => { session.start('offset'); session.modify.edit({distanceText:'10'}); });
  pick(90,90); expect(session.modify.candidate()).toBeNull(); expect(session.getSnapshot().modify?.targetId).toBe('T1');
  pick(90,105); expect(session.modify.candidate()?.result[0]).toMatchObject({start:{x:20,y:100},end:{x:150,y:100}});
  expect(strokes('#ffcf65')).toHaveLength(1); expect(store().undoStack).toHaveLength(0);
  act(() => session.modify.accept()); expect(strokes('#ffcf65')).toHaveLength(0); expect(store().entities.size).toBe(2);
});
