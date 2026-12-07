import { act, cleanup, fireEvent, render as renderUi, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEditorStore } from '../../../lib/dxf-editor/store';

// jsdom has no native canvas. Keep the session/store/commands and workspace real.
vi.mock('../MiniCadCanvas', () => ({ MiniCadCanvas: () => <div aria-label="CAD canvas" /> }));
import MiniCad from '../../../pages/MiniCad';
import { resetCadDrawing } from '../workspaceSession';
import { getLayerDocument } from '../layerDocument';
import { fitCadCamera,clampCadZoom,cadZoomPercent } from '../viewportCamera';

const render = (ui: React.ReactNode) => renderUi(<MemoryRouter>{ui}</MemoryRouter>);

const store = () => useEditorStore.getState();
function enter(text: string) {
  const input = screen.getByRole('textbox', { name: 'CAD command' });
  fireEvent.change(input, { target: { value: text } });
  fireEvent.submit(input.closest('form')!);
}

beforeEach(() => { store().reset(); resetCadDrawing(); });
afterEach(cleanup);

describe('Mini CAD workspace, distinct from legacy Healing', () => {
  it('fits a valid million-mm circle inside the viewport without changing the document or history', () => {
    render(<MiniCad />); enter('CIRCLE'); enter('0,0'); enter('1000000');
    expect(store().entities.size).toBe(1);
    const document=store().entities,undo=store().undoStack,redo=store().redoStack,selection=store().selectedIds,layers=getLayerDocument(document);
    fireEvent.click(screen.getByRole('button',{name:'Zoom to fit'}));
    const camera=store().camera;
    for(const [x,y] of [[-1000000,0],[1000000,0],[0,-1000000],[0,1000000]]) {
      const sx=(x-camera.x)*camera.zoom,sy=480-(y-camera.y)*camera.zoom;
      expect(sx).toBeGreaterThanOrEqual(50-1e-7);expect(sx).toBeLessThanOrEqual(590+1e-7);
      expect(sy).toBeGreaterThanOrEqual(50-1e-7);expect(sy).toBeLessThanOrEqual(430+1e-7);
    }
    expect(-camera.x*camera.zoom).toBeCloseTo(320,7);expect(480+camera.y*camera.zoom).toBeCloseTo(240,7);
    expect(store().entities).toBe(document);expect(store().undoStack).toBe(undo);expect(store().redoStack).toBe(redo);
    expect(store().selectedIds).toBe(selection);expect(getLayerDocument(store().entities)).toBe(layers);
  });

  it('shows a positive fractional percent for a fitted large drawing', () => {
    render(<MiniCad />);act(()=>store().setCamera({zoom:0.00019}));
    expect(screen.getByText('Select · 0.019%')).toBeInTheDocument();
  });

  it('centers an ordinary circle at the existing Fit cap', () => {
    render(<MiniCad />);enter('CIRCLE');enter('10,20');enter('10');
    fireEvent.click(screen.getByRole('button',{name:'Zoom to fit'}));
    expect(store().camera).toEqual({x:-22,y:-4,zoom:10});
  });

  it('retains the established empty Fit camera and ignores invalid measurements', () => {
    render(<MiniCad />);act(()=>store().setCamera({x:30,y:40,zoom:5}));
    fireEvent.click(screen.getByRole('button',{name:'Zoom to fit'}));expect(store().camera).toEqual({x:0,y:0,zoom:1});
    const circle={id:'range',type:'CIRCLE' as const,center:{x:0,y:0},radius:1000000,layer:'0',color:'#ffffff',visible:true,locked:false};
    for(const [w,h]of [[0,480],[-1,480],[640,NaN],[Infinity,480]])expect(fitCadCamera([circle],w,h)).toBeNull();
    expect(fitCadCamera([],640,480)).toBeNull();
    const tiny=fitCadCamera([circle],40,30)!;expect(tiny.zoom).toBeGreaterThan(0);
    expect(-tiny.x*tiny.zoom).toBeCloseTo(20);expect(30+tiny.y*tiny.zoom).toBeCloseTo(15);
    expect((1000000-tiny.x)*tiny.zoom).toBeLessThanOrEqual(40-7.5+1e-7);
    expect(30-(-1000000-tiny.y)*tiny.zoom).toBeLessThanOrEqual(30-7.5+1e-7);
    for(const invalid of [NaN,Infinity,-1,0])expect(clampCadZoom(invalid)).toBe(1);
    expect(clampCadZoom(1e-12)).toBe(1e-8);expect(clampCadZoom(100)).toBe(50);
    expect(cadZoomPercent(1e-8)).toBe('0.000001');expect(cadZoomPercent(5.06)).toBe('506');
  });
  it('starts a genuine empty mm document with CAD shell and bounded DXF file actions', () => {
    render(<MiniCad />);
    expect(screen.getByRole('heading', { name: /CAD Workspace/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Drawing\d+/ })).toBeInTheDocument();
    expect(screen.queryByText('File Healing')).not.toBeInTheDocument();
    expect(store().entities.size).toBe(0);
    expect(screen.getByRole('button', { name: 'Open DXF' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Export DXF copy' })).toBeEnabled();
    expect(screen.getByText(/Đơn vị: mm/)).toBeInTheDocument();
  });

  it('creates geometry through the real command form and Undo/Redo controls', () => {
    render(<MiniCad />); enter('LINE'); enter('0,0'); enter('100,0'); enter('');
    const original = store().getEntitiesArray(); expect(original).toHaveLength(1);
    expect(screen.getByRole('tab', { name: /Drawing\d+.*\*/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' })); expect(store().entities.size).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Redo' })); expect(store().getEntitiesArray()).toEqual(original);
  });

  it('retains document/history through inspector changes, resize and New in a separate tab', () => {
    render(<MiniCad />); enter('LINE'); enter('0,0'); enter('100,0'); enter('');
    const document = store().entities, history = store().undoStack;
    fireEvent.click(screen.getByRole('button', { name: 'Toggle Properties' }));
    act(() => window.dispatchEvent(new Event('resize')));
    fireEvent.click(screen.getByRole('button', { name: 'Toggle Properties' }));
    expect(store().entities).toBe(document); expect(store().undoStack).toBe(history);
    fireEvent.click(screen.getByRole('button', { name: 'New drawing' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(store().entities.size).toBe(0); expect(store().undoStack).toHaveLength(0);
    fireEvent.click(screen.getAllByRole('tab')[0]); expect(store().entities).toBe(document); expect(store().undoStack).toBe(history);
  });

  it('uses Escape and global Undo/Redo while command input has focus', () => {
    render(<MiniCad />); enter('CIRCLE'); enter('50,40'); enter('15');
    const input = screen.getByRole('textbox', { name: 'CAD command' });
    fireEvent.keyDown(input, { key: 'z', ctrlKey: true }); expect(store().entities.size).toBe(0);
    fireEvent.keyDown(input, { key: 'y', ctrlKey: true }); expect(store().entities.size).toBe(1);
    enter('LINE'); enter('0,0'); fireEvent.keyDown(input, { key: 'Escape' });
    expect(store().entities.size).toBe(1); expect(screen.getByRole('status')).toHaveTextContent(/Chọn đối tượng/);
  });
});
