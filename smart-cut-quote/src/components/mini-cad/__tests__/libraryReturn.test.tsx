import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { useQuoteStore } from '../../../stores/quoteStore';
import PartLibrary from '../../../pages/PartLibrary';

const database = vi.hoisted(() => ({ materials: vi.fn() }));
const grid = vi.hoisted(() => ({ setPage: vi.fn(), scrollToIndexes: vi.fn(), setCellFocus: vi.fn() }));
// jsdom cannot load the grid's external CSS. Keep the real page/data lifecycle;
// expose a grid API only after the grid actually mounts, just like DataGrid.
vi.mock('@mui/x-data-grid', async () => {
  const React = await import('react');
  return {
    useGridApiRef: () => React.useRef(null),
    DataGrid: ({ apiRef, rows }: { apiRef: { current: unknown }; rows: { id: string; name: string }[] }) => {
      React.useLayoutEffect(() => { apiRef.current = grid; return () => { apiRef.current = null; }; }, []);
      return <div role="grid">{rows.map(row => <div key={row.id}>{row.name}</div>)}</div>;
    },
  };
});
vi.mock('../../../services/database', () => ({ getAllMaterials: database.materials, getAllMachines: async () => [], getAllOperations: async () => [], getNestingSettings: async () => ({}) }));
vi.mock('../../../components/Viewer/DxfThumbnail', () => ({ default: () => <span /> }));
vi.mock('../../../components/Viewer/PartThumbnail', () => ({ default: () => <span /> }));
vi.mock('../../../services/duplicateDetectionService', () => ({ findDuplicatePartsBatch: async () => new Map() }));
afterEach(cleanup);
it('focuses the new row after Library database loading completes and preserves previous selection', async () => {
  vi.clearAllMocks();
  useQuoteStore.getState().resetQuote();
  let finish!: (m: never[]) => void;
  database.materials.mockReturnValue(new Promise<never[]>(r => { finish = r; }));
  const old = { id: 'old', name: 'old.dxf', path: 'old', size: 0, quantity: 7, operations: ['Bend'], selected: true, status: 'ok' as const };
  useQuoteStore.getState().addFiles([old, { ...old, id: 'added', name: 'added.dxf', quantity: 1, operations: [] }]);
  render(<MemoryRouter initialEntries={[{ pathname: '/library', state: { cadAddedIds: ['added'], cadDraftId: useQuoteStore.getState().draftSessionId } }]}><PartLibrary /></MemoryRouter>);
  // Give the original premature return effect time to run while no grid exists.
  await new Promise(r => setTimeout(r, 20));
  finish([]);
  await screen.findByText('added.dxf');
  await waitFor(() => expect(grid.setCellFocus).toHaveBeenCalledWith('added', 'name'));
  expect(grid.scrollToIndexes).toHaveBeenCalledWith({ rowIndex: 1 });
  expect(useQuoteStore.getState().files[0]).toBe(old);
  expect(useQuoteStore.getState().files[0].selected).toBe(true);
});
