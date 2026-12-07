import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';

const dragMocks = vi.hoisted(() => ({
  onDragDropEvent: vi.fn(),
  unlisten: vi.fn(),
  processAndSplitDxfFiles: vi.fn(),
}));

vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({
    label: 'main',
    onDragDropEvent: dragMocks.onDragDropEvent,
  }),
}));
vi.mock('../../components/mini-cad/NewPartButton', () => ({ default: () => <div /> }));
vi.mock('../../features/photo-to-cad/components/PhotoToCadButton', () => ({
  default: ({ externalQueuePaths }: { externalQueuePaths?: string[] | null }) => (
    <div data-testid="photo-dropped">{(externalQueuePaths || []).join('|')}</div>
  ),
}));
vi.mock('../../components/QuickPart/QuickPartDialog', () => ({ default: () => <div /> }));
vi.mock('../../components/FileList/FileUploadButton', () => ({ default: () => <div /> }));
vi.mock('../../components/FileList/FileListGrid', () => ({ default: () => <div /> }));
vi.mock('../../components/Viewer/PartViewer', () => ({ default: () => <div /> }));
vi.mock('../../components/SplitPreview', () => ({
  MultiPartPreviewContainer: () => <div />,
  SinglePartPreviewContainer: () => <div />,
}));
vi.mock('../../services/dxfPartSplitterService', () => ({
  processAndSplitDxfFiles: dragMocks.processAndSplitDxfFiles,
}));
vi.mock('../../services/database', () => ({
  getAllMaterials: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../services/pricingServiceV2', () => ({
  getSettings: vi.fn().mockResolvedValue({ default_material_selection_mode: 'manual' }),
}));

import FileUpload from '../FileUpload';

describe('HIGH-02 — FileUpload Tauri v2 onDragDropEvent Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (window as any).__TAURI_INTERNALS__ = {};
    dragMocks.onDragDropEvent.mockResolvedValue(dragMocks.unlisten);
    dragMocks.processAndSplitDxfFiles.mockResolvedValue({
      files: [],
      analysisResults: new Map(),
    });
  });

  afterEach(() => {
    cleanup();
    delete (window as any).__TAURI_INTERNALS__;
  });

  it('registers Tauri v2 getCurrentWebview().onDragDropEvent, dispatches dropped DXF/image paths, and cleans up on unmount', async () => {
    let capturedHandler: ((event: any) => void) | undefined;
    dragMocks.onDragDropEvent.mockImplementation(async (cb: (event: any) => void) => {
      capturedHandler = cb;
      return dragMocks.unlisten;
    });

    const { getByTestId, unmount } = render(
      <MemoryRouter initialEntries={['/upload']}>
        <FileUpload />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(dragMocks.onDragDropEvent).toHaveBeenCalledTimes(1);
    });
    expect(capturedHandler).toBeTypeOf('function');

    // Simulate Tauri v2 drop event containing both a DXF and a PNG image
    await act(async () => {
      capturedHandler!({
        payload: {
          type: 'drop',
          paths: ['D:\\CAD\\flange.dxf', 'D:\\Photos\\sample_part.png'],
          position: { x: 100, y: 100 },
        },
      });
    });

    await waitFor(() => {
      expect(dragMocks.processAndSplitDxfFiles).toHaveBeenCalledWith(['D:\\CAD\\flange.dxf']);
    });
    expect(getByTestId('photo-dropped').textContent).toBe('D:\\Photos\\sample_part.png');

    unmount();
    expect(dragMocks.unlisten).toHaveBeenCalledTimes(1);
  });

  it('ignores background drops on FileUpload while a modal dialog is open', async () => {
    let capturedHandler: ((event: any) => void) | undefined;
    dragMocks.onDragDropEvent.mockImplementation(async (cb: (event: any) => void) => {
      capturedHandler = cb;
      return dragMocks.unlisten;
    });

    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    document.body.appendChild(modal);

    try {
      const { unmount } = render(
        <MemoryRouter initialEntries={['/upload']}>
          <FileUpload />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(dragMocks.onDragDropEvent).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        capturedHandler!({
          payload: {
            type: 'drop',
            paths: ['D:\\CAD\\should_not_mutate_behind_modal.dxf'],
            position: { x: 50, y: 50 },
          },
        });
      });

      expect(dragMocks.processAndSplitDxfFiles).not.toHaveBeenCalled();
      unmount();
    } finally {
      modal.remove();
    }
  });
});
