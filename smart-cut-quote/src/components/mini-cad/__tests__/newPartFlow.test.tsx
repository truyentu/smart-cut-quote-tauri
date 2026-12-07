import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { useQuoteStore } from '../../../stores/quoteStore';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { useI18n } from '../../../i18n';
import { resetCadDrawing, createCadDrawing } from '../workspaceSession';
import NewPartButton from '../NewPartButton';
import PhotoToCadButton from '../../../features/photo-to-cad/components/PhotoToCadButton';
vi.mock('../MiniCadCanvas', () => ({ MiniCadCanvas: () => <div aria-label="CAD canvas" /> }));
import MiniCad from '../../../pages/MiniCad';

function Origin() {
  const location = useLocation();
  return <><NewPartButton origin="/upload" /><output data-testid="returned">{JSON.stringify(location.state)}</output></>;
}
function start() {
  render(<MemoryRouter initialEntries={['/upload']}><Routes><Route path="/upload" element={<Origin />} /><Route path="/cad" element={<MiniCad />} /></Routes></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Vẽ part mới' }));
}
function enter(text: string) {
  const input = screen.getByRole('textbox', { name: 'CAD command' });
  fireEvent.change(input, { target: { value: text } }); fireEvent.submit(input.closest('form')!);
}
beforeEach(() => { useI18n.getState().setLanguage('vi'); useQuoteStore.getState().resetQuote(); resetCadDrawing(); vi.mocked(invoke).mockReset(); });
afterEach(() => { cleanup(); useI18n.getState().setLanguage('en'); });
describe('New Part → Mini CAD → quote vertical slice', () => {
  it('adds verified part and returns new row IDs without changing existing rows', async () => {
    vi.mocked(invoke).mockImplementation(async (_command, args) => ({ path: 'managed/new.dxf', content: (args as {content: string}).content }));
    start(); enter('CIRCLE'); enter('0,0'); enter('10');
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra part' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('1 part');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm vào báo giá' }));
    await screen.findByRole('button', { name: 'Vẽ part mới' });
    expect(useQuoteStore.getState().files).toHaveLength(1);
    expect(screen.getByTestId('returned')).toHaveTextContent(useQuoteStore.getState().files[0].id);
    expect(invoke).toHaveBeenCalledWith('create_cad_part_copy', expect.any(Object));
  });
  it('retains drawing and history after Back and New Part reentry', () => {
    start(); enter('CIRCLE'); enter('0,0'); enter('10');
    const document = useEditorStore.getState().entities, history = useEditorStore.getState().undoStack;
    fireEvent.click(screen.getByRole('button', { name: 'Quay về báo giá' }));
    fireEvent.click(screen.getByRole('button', { name: 'Vẽ part mới' }));
    expect(useEditorStore.getState().entities).toBe(document); expect(useEditorStore.getState().undoStack).toBe(history);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' })); expect(useEditorStore.getState().entities.size).toBe(0);
  });
  it('rejects open geometry and leaves document/quote unchanged after disk failure', async () => {
    start(); enter('LINE'); enter('0,0'); enter('10,0'); enter('');
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra part' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/hở|kín/); expect(invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    enter('CIRCLE'); enter('0,0'); enter('10');
    vi.mocked(invoke).mockRejectedValue(new Error('disk full'));
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra part' }));
    fireEvent.click(screen.getByRole('button', { name: 'Thêm vào báo giá' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('disk full'));
    expect(useQuoteStore.getState().files).toHaveLength(0); expect(useEditorStore.getState().entities.size).toBe(1);
  });
  it('does not publish an Add result into another tab with identical geometry', async () => {
    let complete!:(value:unknown)=>void,content='';
    vi.mocked(invoke).mockImplementation(async(_command,args:any)=>{content=args.content;return new Promise(resolve=>{complete=resolve;});});
    start();enter('CIRCLE');enter('0,0');enter('10');const entities=useEditorStore.getState().getEntitiesArray();
    fireEvent.click(screen.getByRole('button',{name:'Kiểm tra part'}));fireEvent.click(screen.getByRole('button',{name:'Thêm vào báo giá'}));
    await waitFor(()=>expect(complete).toBeDefined());
    act(()=>{createCadDrawing();useEditorStore.getState().setEntities(structuredClone(entities));});
    await act(async()=>{complete({path:'copy.dxf',content});});
    await waitFor(()=>expect(useQuoteStore.getState().files).toHaveLength(0));
    expect(screen.getByRole('alert')).toHaveTextContent(/Session đã đổi/);
  });

  it('localizes NewPartButton and PhotoToCadButton between English and Vietnamese', () => {
    useI18n.getState().setLanguage('en');
    render(
      <MemoryRouter initialEntries={['/upload']}>
        <NewPartButton origin="/upload" />
        <PhotoToCadButton origin="/upload" />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Draw New Part' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'From Photo' })).toBeInTheDocument();

    act(() => {
      useI18n.getState().setLanguage('vi');
    });
    expect(screen.getByRole('button', { name: 'Vẽ part mới' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Từ ảnh chụp' })).toBeInTheDocument();
  });
});
