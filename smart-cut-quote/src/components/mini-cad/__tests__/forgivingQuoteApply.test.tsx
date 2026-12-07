import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { useQuoteStore } from '../../../stores/quoteStore';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { analyzeDxfContentForParts, createDxfFilesFromParts } from '../../../services/dxfPartSplitterService';
import { getCadWorkspace, resetCadDrawing } from '../workspaceSession';
import EditInCadButton from '../EditInCadButton';
import MiniCad from '../../../pages/MiniCad';

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock('../MiniCadCanvas', () => ({ MiniCadCanvas: () => <div aria-label="CAD canvas" /> }));

const sampleViDxf = readFileSync(
  '../../SmartCut_Test_DXF_DWG/01_DWG_DXF_MultiPart_Samples/Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf',
  'utf8',
);

// Broken 2-part DXF with 1 unclosed polyline (triggers 1 error row on upload)
const brokenTwoPartDxf = [
  '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1021', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LWPOLYLINE', '5', 'A1', '8', '0', '90', '4', '70', '0',
  '10', '0', '20', '0', '10', '100', '20', '0', '10', '100', '20', '60', '10', '0', '20', '60',
  '0', 'LWPOLYLINE', '5', 'A2', '8', '0', '90', '4', '70', '1',
  '10', '150', '20', '0', '10', '230', '20', '0', '10', '230', '20', '50', '10', '150', '20', '50',
  '0', 'TEXT', '5', 'A3', '8', '0', '10', '10', '20', '10', '30', '0', '40', '5', '1', 'Ghi chú thép tấm',
  '0', 'ENDSEC', '0', 'EOF', '',
].join('\n');

let vfs: Map<string, string>;
const quote = () => useQuoteStore.getState();
const editor = () => useEditorStore.getState();

function Origin({ fileId }: { fileId: string }) {
  const location = useLocation();
  return (
    <>
      <EditInCadButton fileId={fileId} origin="/upload" />
      <output data-testid="return-state">{JSON.stringify(location.state)}</output>
    </>
  );
}

beforeEach(async () => {
  quote().resetQuote();
  resetCadDrawing();
  vfs = new Map([
    ['Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf', sampleViDxf],
    ['broken-two.dxf', brokenTwoPartDxf],
  ]);

  const analysis = await analyzeDxfContentForParts(sampleViDxf, 'Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf');
  const partFiles = createDxfFilesFromParts(
    { ...analysis, originalFilePath: 'Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf' },
    'bay-1',
  );
  partFiles[0].quantity = 12;
  partFiles[0].operations = ['Tap M8'];
  partFiles[1].quantity = 3;
  quote().addFiles(partFiles);

  vi.mocked(invoke).mockReset().mockImplementation(async (cmd, args: any) => {
    if (cmd === 'read_dxf_file') return vfs.get(args.path);
    if (cmd === 'create_cad_part_copy') {
      const copyPath = `copy-${args.requestId ?? '1'}.dxf`;
      vfs.set(copyPath, args.content);
      return { path: copyPath, content: args.content };
    }
    if (cmd === 'create_cad_selected_copy') {
      vfs.set(args.path, args.content);
      return { path: args.path, content: args.content };
    }
    if (cmd === 'replace_cad_file') {
      vfs.set(args.path, args.content);
      return { path: args.path, content: args.content };
    }
    throw new Error(`Unexpected invoke: ${cmd}`);
  });
  vi.mocked(save).mockReset().mockResolvedValue('Ban_Ve_Bay_Ghi_Chu_Gia_Cong-save-as.dxf');
});

afterEach(cleanup);

describe('Forgiving DXF editTarget, Save As & Quote Apply', () => {
  it('preserves editTarget, selects Part 1 via bbox fallback, and supports Forgiving Save As', async () => {
    const targetId = quote().files[0].id;
    render(
      <MemoryRouter initialEntries={['/upload']}>
        <Routes>
          <Route path="/upload" element={<Origin fileId={targetId} />} />
          <Route path="/cad" element={<MiniCad />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit in Mini CAD' }));
    await screen.findByRole('dialog', { name: 'DXF inventory' });
    fireEvent.click(screen.getByRole('button', { name: 'Mở chế độ tương thích (Forgiving DXF)' }));

    await waitFor(() => expect(editor().entities.size).toBe(15));
    expect(getCadWorkspace().source?.forgiving).toBe(true);
    expect(getCadWorkspace().editTarget?.fileId).toBe(targetId);
    expect(screen.getByRole('button', { name: 'Kiểm tra thay đổi' })).toBeInTheDocument();
    expect(editor().selectedIds.size).toBeGreaterThanOrEqual(5);

    fireEvent.click(screen.getByRole('button', { name: 'Save DXF As' }));
    await waitFor(() => expect(vfs.has('Ban_Ve_Bay_Ghi_Chu_Gia_Cong-save-as.dxf')).toBe(true));
    expect(vfs.get('Ban_Ve_Bay_Ghi_Chu_Gia_Cong-save-as.dxf')).toContain('Nhôm 5052');
  });

  it('edits Part 1 in Vietnamese multi-part DXF and Applies geometry back to Quote while preserving settings', async () => {
    const targetId = quote().files[0].id;
    render(
      <MemoryRouter initialEntries={['/upload']}>
        <Routes>
          <Route path="/upload" element={<Origin fileId={targetId} />} />
          <Route path="/cad" element={<MiniCad />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit in Mini CAD' }));
    await screen.findByRole('dialog', { name: 'DXF inventory' });
    fireEvent.click(screen.getByRole('button', { name: 'Mở chế độ tương thích (Forgiving DXF)' }));
    await waitFor(() => expect(editor().entities.size).toBe(15));

    // Widen Part 1 outer polyline from 200x150 to 250x150
    const part1Poly = [...editor().entities.values()].find(
      e => e.type === 'POLYLINE' && e.vertices.some(v => v.x === 200 && v.y === 150),
    );
    expect(part1Poly).toBeDefined();
    act(() => {
      editor().updateEntity(part1Poly!.id, {
        vertices: [
          { x: 0, y: 0 },
          { x: 250, y: 0 },
          { x: 250, y: 150 },
          { x: 0, y: 150 },
        ],
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra thay đổi' }));
    const applyDialog = await screen.findByRole('dialog', { name: 'Apply vào báo giá' });
    expect(applyDialog).toHaveTextContent('250 × 150 mm');

    fireEvent.click(within(applyDialog).getByRole('button', { name: 'Apply vào báo giá' }));
    await screen.findByRole('button', { name: 'Edit in Mini CAD' });

    const filesAfter = quote().files;
    expect(filesAfter).toHaveLength(3);
    const updatedPart1 = filesAfter.find(f => f.id === targetId)!;
    expect(updatedPart1.metadata?.dimensions?.width).toBeCloseTo(250, 1);
    expect(updatedPart1.metadata?.dimensions?.height).toBeCloseTo(150, 1);
    expect(updatedPart1.quantity).toBe(12);
    expect(updatedPart1.operations).toEqual(['Tap M8']);
    expect(updatedPart1.editVersion).toBe(1);
    expect(updatedPart1.path).not.toBe('Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf');
    // Working copy preserves Vietnamese notes & original file untouched
    expect(vfs.get(updatedPart1.path)).toContain('Nhôm 5052');
    expect(vfs.get('Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf')).toBe(sampleViDxf);
  });

  it('repairs 1 broken open-contour row into 2 parts and replaces the quote group cleanly', async () => {
    quote().resetQuote();
    quote().addFiles([
      {
        id: 'err-row-1',
        name: 'broken-two.dxf',
        path: 'broken-two.dxf',
        size: brokenTwoPartDxf.length,
        quantity: 4,
        material: 'SS304',
        operations: ['Deburr'],
        status: 'error',
        hasOpenContours: true,
      },
    ]);

    render(
      <MemoryRouter initialEntries={['/upload']}>
        <Routes>
          <Route path="/upload" element={<Origin fileId="err-row-1" />} />
          <Route path="/cad" element={<MiniCad />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit in Mini CAD' }));
    await screen.findByRole('dialog', { name: 'DXF inventory' });
    fireEvent.click(screen.getByRole('button', { name: 'Mở chế độ tương thích (Forgiving DXF)' }));
    await waitFor(() => expect(editor().entities.size).toBe(3));

    // Close the open polyline
    const openPoly = [...editor().entities.values()].find(e => e.type === 'POLYLINE' && !e.closed);
    expect(openPoly).toBeDefined();
    act(() => {
      editor().updateEntity(openPoly!.id, { closed: true });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra thay đổi' }));
    const applyDialog = await screen.findByRole('dialog', { name: 'Apply vào báo giá' });
    expect(applyDialog).toHaveTextContent('1 → 2 part');

    fireEvent.click(within(applyDialog).getByRole('button', { name: 'Apply vào báo giá' }));
    await screen.findByRole('button', { name: 'Edit in Mini CAD' });

    const filesAfter = quote().files;
    expect(filesAfter).toHaveLength(2);
    expect(filesAfter.every(f => f.status === 'ok' && f.hasOpenContours === false)).toBe(true);
    expect(filesAfter.every(f => f.material === 'SS304')).toBe(true);
  });

  it('rejects Forgiving Apply cleanly when a cut contour remains open', async () => {
    quote().resetQuote();
    quote().addFiles([
      {
        id: 'err-row-open',
        name: 'broken-two.dxf',
        path: 'broken-two.dxf',
        size: brokenTwoPartDxf.length,
        quantity: 1,
        operations: [],
        status: 'error',
        hasOpenContours: true,
      },
    ]);

    render(
      <MemoryRouter initialEntries={['/upload']}>
        <Routes>
          <Route path="/upload" element={<Origin fileId="err-row-open" />} />
          <Route path="/cad" element={<MiniCad />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit in Mini CAD' }));
    await screen.findByRole('dialog', { name: 'DXF inventory' });
    fireEvent.click(screen.getByRole('button', { name: 'Mở chế độ tương thích (Forgiving DXF)' }));
    await waitFor(() => expect(editor().entities.size).toBe(3));

    // Make a minor edit without closing the open polyline so 'Kiểm tra thay đổi' is enabled
    const textEntity = [...editor().entities.values()].find(e => e.type !== 'POLYLINE');
    expect(textEntity).toBeDefined();
    act(() => {
      editor().updateEntity(textEntity!.id, { layer: '0' });
      // Ensure dirty by moving the closed poly slightly
      const closedPoly = [...editor().entities.values()].find(e => e.type === 'POLYLINE' && e.closed)!;
      if (closedPoly.type === 'POLYLINE') {
        editor().updateEntity(closedPoly.id, {
          vertices: closedPoly.vertices.map(v => ({ x: v.x + 1, y: v.y })),
        });
      }
    });

    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra thay đổi' }));
    await screen.findByText(/Vá biên hở/);
    expect(screen.queryByRole('dialog', { name: 'Apply vào báo giá' })).not.toBeInTheDocument();
  });
});
