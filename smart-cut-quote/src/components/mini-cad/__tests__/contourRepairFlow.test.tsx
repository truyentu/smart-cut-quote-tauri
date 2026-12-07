import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { useQuoteStore } from '../../../stores/quoteStore';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { resetCadDrawing } from '../workspaceSession';
import EditInCadButton from '../EditInCadButton';
import FileListGrid, { clearFileListParseCache } from '../../FileList/FileListGrid';
import MiniCad from '../../../pages/MiniCad';

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock('../MiniCadCanvas', () => ({ MiniCadCanvas: () => <div aria-label="CAD canvas" /> }));

const openContourDxf = [
  '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1021', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LINE', '5', '10', '8', '0', '10', '0', '20', '0', '30', '0', '11', '100', '21', '0', '31', '0',
  '0', 'LINE', '5', '11', '8', '0', '10', '100', '20', '0.4', '30', '0', '11', '100', '21', '60', '31', '0',
  '0', 'LINE', '5', '12', '8', '0', '10', '100', '20', '60', '30', '0', '11', '0', '21', '60', '31', '0',
  '0', 'LINE', '5', '13', '8', '0', '10', '0', '20', '60', '30', '0', '11', '0', '21', '0', '31', '0',
  '0', 'TEXT', '5', '14', '8', '0', '10', '10', '20', '30', '30', '0', '40', '5', '1', 'Tấm gá dày 3ly',
  '0', 'ENDSEC', '0', 'EOF', '',
].join('\n');

let vfs: Map<string, string>;

beforeEach(() => {
  clearFileListParseCache();
  useQuoteStore.getState().resetQuote();
  resetCadDrawing();
  vfs = new Map([['open-plate.dxf', openContourDxf]]);
  useQuoteStore.getState().addFiles([
    {
      id: 'broken-1',
      name: 'open-plate.dxf',
      path: 'open-plate.dxf',
      size: openContourDxf.length,
      quantity: 5,
      operations: ['Laser'],
      status: 'error',
      hasOpenContours: true,
    },
  ]);

  vi.mocked(invoke).mockReset().mockImplementation(async (cmd, args: any) => {
    if (cmd === 'read_dxf_file') return vfs.get(args.path);
    if (cmd === 'create_cad_part_copy') {
      const p = `fixed-${args.requestId ?? '1'}.dxf`;
      vfs.set(p, args.content);
      return { path: p, content: args.content };
    }
    throw new Error(`Unexpected invoke: ${cmd}`);
  });
});

afterEach(cleanup);

function enter(text: string) {
  const input = screen.getByRole('textbox', { name: 'CAD command' });
  fireEvent.change(input, { target: { value: text } });
  fireEvent.submit(input.closest('form')!);
}

describe('MiniCAD ContourRepairDialog workflow', () => {
  it('detects 0.4mm open gap via REPAIR command, auto-fixes in 1 Undo step, and Applies cleanly back to Quote', async () => {
    render(
      <MemoryRouter initialEntries={['/upload']}>
        <Routes>
          <Route path="/upload" element={<EditInCadButton fileId="broken-1" origin="/upload" />} />
          <Route path="/cad" element={<MiniCad />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit in Mini CAD' }));
    await screen.findByRole('dialog', { name: 'DXF inventory' });
    fireEvent.click(screen.getByRole('button', { name: 'Mở chế độ tương thích (Forgiving DXF)' }));
    await waitFor(() => expect(useEditorStore.getState().entities.size).toBe(5));

    // Launch Contour Repair via command line
    enter('REPAIR');
    const repairDialog = await screen.findByRole('dialog', { name: 'Kiểm tra & Vá biên hở' });
    expect(repairDialog).toHaveTextContent(/Khe hở \(Gap\)/);

    // Apply auto-fix in 1 Undo step
    fireEvent.click(within(repairDialog).getByRole('button', { name: /Tự động vá \(1 lỗi\)/ }));
    await waitFor(() => expect(useEditorStore.getState().undoStack).toHaveLength(1));
    await waitFor(() => expect(repairDialog).toHaveTextContent('Biên cắt đã khép kín (0 lỗi)'));

    // Close repair dialog and Apply to Quote
    fireEvent.click(within(repairDialog).getByRole('button', { name: 'Đóng' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra thay đổi' }));
    const applyDialog = await screen.findByRole('dialog', { name: 'Apply vào báo giá' });
    fireEvent.click(within(applyDialog).getByRole('button', { name: 'Apply vào báo giá' }));

    await screen.findByRole('button', { name: 'Edit in Mini CAD' });
    const updated = useQuoteStore.getState().files[0];
    expect(updated.status).toBe('ok');
    expect(updated.hasOpenContours).toBe(false);
    expect(updated.quantity).toBe(5);
    expect(updated.operations).toEqual(['Laser']);
    expect(updated.editVersion).toBe(1);
    expect(vfs.get(updated.path)).toContain('Tấm gá dày 3ly');
  });

  it('opens ContourRepairDialog automatically when clicking Fix button on FileListGrid for an Open Contour file', async () => {
    // Give the file a > 1mm gap so dxfValidationService flags DISCONNECTED_CONTOUR & FileListGrid renders red Fix button
    const bigGapDxf = openContourDxf.replace('100\n20\n0.4', '100\n20\n1.5');
    vfs.set('open-plate.dxf', bigGapDxf);

    render(
      <MemoryRouter initialEntries={['/upload']}>
        <Routes>
          <Route path="/upload" element={<FileListGrid />} />
          <Route path="/cad" element={<MiniCad />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.queryByRole('button', { name: 'DXF Healing (legacy)' })).not.toBeInTheDocument();
    const fixBtn = await screen.findByRole('button', { name: /Fix/i });
    fireEvent.click(fixBtn);

    await screen.findByRole('dialog', { name: 'DXF inventory' });
    fireEvent.click(screen.getByRole('button', { name: 'Mở chế độ tương thích (Forgiving DXF)' }));

    // Automatically opens ContourRepairDialog without typing REPAIR!
    const repairDialog = await screen.findByRole('dialog', { name: 'Kiểm tra & Vá biên hở' });
    // Raise tolerance to 2.0mm to auto-fix the 1.5mm gap
    fireEvent.click(within(repairDialog).getByRole('button', { name: '2.0 mm' }));
    fireEvent.click(within(repairDialog).getByRole('button', { name: /Tự động vá \(1 lỗi\)/ }));
    await waitFor(() => expect(repairDialog).toHaveTextContent('Biên cắt đã khép kín (0 lỗi)'));
  });
});
