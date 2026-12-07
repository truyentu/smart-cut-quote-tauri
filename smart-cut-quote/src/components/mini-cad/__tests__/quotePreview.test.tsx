import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { readTextFile } from '@tauri-apps/plugin-fs';
import DxfViewer from '../../Viewer/DxfViewer';
import DxfThumbnail from '../../Viewer/DxfThumbnail';
import { useQuoteStore } from '../../../stores/quoteStore';
import { addDrawingToQuote, createAddRequest } from '../quoteBridge';

vi.mock('@tauri-apps/plugin-fs', () => ({ readTextFile: vi.fn().mockRejectedValue('forbidden path: outside dialog scope') }));
const arc = vi.fn();
const context = new Proxy({ arc }, { get: (target, key) => key in target ? target[key as keyof typeof target] : vi.fn() });
beforeEach(() => {
  vi.clearAllMocks();
  useQuoteStore.getState().resetQuote();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 500, height: 400 } as DOMRect);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const circle = { id: 'circle', type: 'CIRCLE' as const, layer: '0', color: '#a4e7c2', visible: true, locked: false, center: { x: 50, y: 50 }, radius: 2 };

it('renders a managed CAD DXF through the existing native reader without dialog file scope', async () => {
  const request = createAddRequest([circle], { draftId: useQuoteStore.getState().draftSessionId, route: '/upload' });
  vi.mocked(invoke).mockResolvedValue(request.content);
  render(<DxfViewer filePath="managed/cad-parts/new.dxf" />);
  await waitFor(() => expect(arc).toHaveBeenCalled());
  expect(invoke).toHaveBeenCalledWith('read_dxf_file', { path: 'managed/cad-parts/new.dxf' });
  expect(readTextFile).not.toHaveBeenCalled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('keeps verified analytic metadata and contour status when previewing a small new part', async () => {
  const request = createAddRequest([circle], { draftId: useQuoteStore.getState().draftSessionId, route: '/upload' });
  await addDrawingToQuote(request, async () => ({ path: 'managed/new.dxf', content: request.content }));
  const file = useQuoteStore.getState().files[0];
  vi.mocked(invoke).mockResolvedValue(request.content);
  render(<DxfViewer filePath={file.path} fileId={file.id} />);
  await waitFor(() => expect(arc).toHaveBeenCalled());
  expect(useQuoteStore.getState().files[0].metadata).toEqual(file.metadata);
  expect(useQuoteStore.getState().files[0].metadata?.area).toBeCloseTo(Math.PI * 4, 10);
  expect(useQuoteStore.getState().files[0].status).toBe('ok');
});

it('renders the Library thumbnail of the managed DXF through the same native reader', async () => {
  const request = createAddRequest([circle], { draftId: useQuoteStore.getState().draftSessionId, route: '/library' });
  vi.mocked(invoke).mockResolvedValue(request.content);
  render(<DxfThumbnail filePath="managed/new.dxf" />);
  await waitFor(() => expect(arc).toHaveBeenCalled());
  expect(invoke).toHaveBeenCalledWith('read_dxf_file', { path: 'managed/new.dxf' });
  expect(readTextFile).not.toHaveBeenCalled();
});
