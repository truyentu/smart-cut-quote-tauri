import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import type { CADEntity } from '../../../lib/dxf-editor/types';
import { createMiniCadSession } from '../session';
import { MiniCadCanvas } from '../MiniCadCanvas';

// Rendering stub only: production stage handlers, coordinate conversion and session remain real.
// DPR is an environment contract here; this does not exercise Konva rasterization or Windows DPI.
vi.mock('react-konva', () => {
  const Shape = ({ id, children }: any) => <span id={id}>{children}</span>;
  return {
    Layer: Shape, Line: Shape, Circle: Shape, Rect: Shape, Group: Shape, RegularPolygon: Shape,
    Stage: ({ children, onMouseDown, onMouseMove, onMouseUp, onMouseLeave }: any) => {
      const event = (e: any) => ({ evt: e.nativeEvent, target: { getStage: () => ({ getPointerPosition: () => ({ x: e.clientX, y: e.clientY }) }) } });
      return <div data-testid="stage" onMouseDown={e => onMouseDown(event(e))}
        onMouseMove={e => onMouseMove(event(e))} onMouseUp={e => onMouseUp(event(e))}
        onMouseLeave={onMouseLeave}>{children}</div>;
    },
  };
});

const store = () => useEditorStore.getState();
const geometry: CADEntity[] = [
  { id: 'line', type: 'LINE', start: { x: 20, y: 20 }, end: { x: 60, y: 20 }, layer: '0', color: '#fff', visible: true, locked: false },
  { id: 'circle', type: 'CIRCLE', center: { x: 100, y: 100 }, radius: 20, layer: '0', color: '#fff', visible: true, locked: false },
];
function setup(zoom = 1) {
  store().setEntities(structuredClone(geometry));
  store().setCamera({ x: 0, y: 0, zoom });
  const session = createMiniCadSession(), cursor = vi.fn();
  session.setSnapModes(['endpoint', 'midpoint', 'center']);
  render(<MiniCadCanvas session={session} onCursor={cursor} onSize={() => {}} />);
  return { session, cursor };
}
function raw(kind: 'down' | 'move' | 'up', x: number, y: number, button = 0, shiftKey = false) {
  fireEvent[kind === 'down' ? 'mouseDown' : kind === 'move' ? 'mouseMove' : 'mouseUp'](screen.getByTestId('stage'), { clientX: x, clientY: y, button, shiftKey });
}
function world(kind: 'down' | 'move' | 'up', x: number, y: number, shift = false) {
  const camera = store().camera;
  raw(kind, (x - camera.x) * camera.zoom, 480 - (y - camera.y) * camera.zoom, 0, shift);
}
beforeEach(() => { store().reset(); store().updateSettings({ autoDetectErrors: false }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each([1, 1.25, 2])('live snap/leave/Escape preserve document and history with simulated DPR%s', dpr => {
  vi.stubGlobal('devicePixelRatio', dpr);
  const { session, cursor } = setup(2), map = store().entities, undo = store().undoStack, redo = store().redoStack;
  act(() => session.start('line'));
  for (const [x, y, label] of [[20, 20, 'endpoint'], [40, 20, 'midpoint'], [100, 100, 'center']] as const) {
    world('move', x + 1, y + 1);
    expect(screen.getByRole('note')).toHaveTextContent(`${label} · ${x.toFixed(3)}, ${y.toFixed(3)}`);
    expect(cursor).toHaveBeenLastCalledWith({ x, y });
    expect(session.getSnapshot().points).toEqual([]);
  }
  fireEvent.mouseLeave(screen.getByTestId('stage'));
  expect(screen.queryByRole('note')).not.toBeInTheDocument();
  world('move', 21, 21); expect(screen.getByRole('note')).toHaveTextContent('endpoint');
  act(() => session.escape()); expect(screen.queryByRole('note')).not.toBeInTheDocument();
  expect(store().entities).toBe(map); expect(store().undoStack).toBe(undo); expect(store().redoStack).toBe(redo);
});

it.each([1, 1.25, 2])('middle pan keeps WCS selection/snap and history at simulated DPR%s', dpr => {
  vi.stubGlobal('devicePixelRatio', dpr);
  const { session, cursor } = setup(2);
  act(() => store().setSelection(['circle']));
  const map = store().entities, selection = store().selectedIds, undo = store().undoStack, redo = store().redoStack;
  raw('down', 200, 200, 1); raw('move', 260, 160, 1); raw('up', 260, 160, 1);
  expect(store().camera).toEqual({ x: -30, y: -20, zoom: 2 });
  expect(store().selectedIds).toBe(selection);
  const camera = store().camera;
  raw('move', 300, 160); expect(store().camera).toBe(camera); // released pan cannot resume
  world('down', 40, 20); world('up', 40, 20);
  expect([...store().selectedIds]).toEqual(['circle', 'line']);
  world('down', 40, 20, true); world('up', 40, 20, true);
  expect([...store().selectedIds]).toEqual(['circle']);
  // Shift removes only; repeating it must not add the absent LINE.
  world('down', 40, 20, true); world('up', 40, 20, true);
  expect([...store().selectedIds]).toEqual(['circle']);
  act(() => session.start('line')); world('move', 21, 21);
  expect(cursor).toHaveBeenLastCalledWith({ x: 20, y: 20 });
  expect(screen.getByRole('note')).toHaveTextContent('endpoint · 20.000, 20.000');
  expect(store().entities).toBe(map); expect(store().undoStack).toBe(undo); expect(store().redoStack).toBe(redo);
});

it('pointer leave cancels an active pan before later move/up events', () => {
  setup(); const map = store().entities, undo = store().undoStack;
  raw('down', 200, 200, 1); raw('move', 220, 210, 1);
  const camera = store().camera;
  fireEvent.mouseLeave(screen.getByTestId('stage'));
  raw('move', 300, 300, 1); raw('up', 300, 300, 1);
  expect(store().camera).toBe(camera); expect(store().entities).toBe(map); expect(store().undoStack).toBe(undo);
});
