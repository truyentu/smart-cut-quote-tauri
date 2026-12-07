import { readFileSync } from 'node:fs';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CadFileDialogs } from '../CadFileDialogs';
import { inspectDxf } from '../dxfDocument';
import { inspectForgivingDxf } from '../forgivingDxfCodec';
import type { useCadFiles } from '../useCadFiles';

const sampleViDxf = readFileSync(
  '../../SmartCut_Test_DXF_DWG/01_DWG_DXF_MultiPart_Samples/Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf',
  'utf8',
);

function makeFilesProp(content: string): ReturnType<typeof useCadFiles> {
  const strict = inspectDxf(content);
  const forgiving = strict.document ? null : inspectForgivingDxf(content);
  return {
    busy: false,
    pending: {
      path: 'vfs://workspace/hash/Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf',
      sha256: 'abc',
      ...strict,
      forgiving: forgiving && forgiving.ok && !forgiving.framingError ? forgiving : null,
      rawContent: content,
    },
    error: '',
    operation: 'open',
    locked: () => true,
    blocked: true,
    requestOpen: vi.fn(),
    exportCopy: vi.fn(),
    exportForgiving: vi.fn(),
    save: vi.fn(),
    saveAs: vi.fn(),
    dismiss: vi.fn(),
    confirm: vi.fn(),
    confirmForgiving: vi.fn(),
    dirty: false,
  };
}

afterEach(cleanup);

describe('CadFileDialogs — DXF inventory UX for Forgiving DXF', () => {
  it('shows accurate units (mm), entity breakdown (15 entities), and no misleading <=4 MiB red alert for Vietnamese UTF-8 DXF', () => {
    render(<CadFileDialogs files={makeFilesProp(sampleViDxf)} />);
    const dialog = screen.getByRole('dialog', { name: 'DXF inventory' });

    expect(dialog).toHaveTextContent('AC1021');
    expect(dialog).toHaveTextContent('mm');
    expect(dialog).not.toHaveTextContent('Đơn vị chưa hỗ trợ');
    expect(dialog).toHaveTextContent('15 entities');
    expect(dialog).toHaveTextContent('LWPOLYLINE: 3');
    expect(dialog).toHaveTextContent('CIRCLE: 6');
    expect(dialog).toHaveTextContent('DIMENSION: 2');
    expect(dialog).toHaveTextContent('TEXT: 4');

    // No scary red alert when Forgiving mode succeeded; must not blame <=4 MiB
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(dialog).not.toHaveTextContent('≤4 MiB');

    // Contract #35 button order preserved
    const buttons = within(dialog).getAllByRole('button');
    expect(buttons[0]).toHaveTextContent('Giữ bản vẽ hiện tại');
    expect(buttons[1]).toHaveTextContent('Mở chế độ tương thích (Forgiving DXF)');
  });

  it('still shows red role=alert when both Strict and Forgiving fail on truncated DXF', () => {
    const broken = sampleViDxf.replace(/0\r?\nEOF\r?\n?$/, '');
    render(<CadFileDialogs files={makeFilesProp(broken)} />);
    const dialog = screen.getByRole('dialog', { name: 'DXF inventory' });
    expect(within(dialog).getByRole('alert')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Forgiving DXF/ })).not.toBeInTheDocument();
  });
});
