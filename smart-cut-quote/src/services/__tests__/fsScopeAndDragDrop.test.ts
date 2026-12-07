import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';
import { invoke } from '@tauri-apps/api/core';
import { runNestingWorkflow } from '../nestingService';
import { tauriFileService } from '../../platform/TauriFileService';
import type { DxfFile } from '../../types/quote';

vi.mock('@tauri-apps/plugin-fs', () => ({
  readTextFile: vi.fn(),
  writeTextFile: vi.fn(),
  BaseDirectory: { Desktop: 6 },
}));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const MINIMAL_RECT_DXF = [
  '0', 'SECTION',
  '2', 'ENTITIES',
  '0', 'LWPOLYLINE',
  '8', '0',
  '90', '4',
  '70', '1',
  '10', '0', '20', '0',
  '10', '100', '20', '0',
  '10', '100', '20', '50',
  '10', '0', '20', '50',
  '0', 'ENDSEC',
  '0', 'EOF',
].join('\n');

describe('HIGH-02 — fs:scope Regression Fixes (IPC DXF Read/Write)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('reads saved quote DXF files outside dialog fs:scope via read_dxf_file IPC during re-nesting', async () => {
    // Simulate reopened app where plugin-fs dialog scope is gone
    vi.mocked(readTextFile).mockRejectedValue(new Error('forbidden path: D:\\KhachHang\\BanVe\\mat_bich.dxf'));
    vi.mocked(invoke).mockImplementation(async (cmd, args: any) => {
      if (cmd === 'read_dxf_file') {
        expect(args).toEqual({ path: 'D:\\KhachHang\\BanVe\\mat_bich.dxf' });
        return MINIMAL_RECT_DXF;
      }
      if (cmd === 'run_nesting_integrated') {
        return {
          computation_time_secs: 0.12,
          utilization: 0.65,
          strip_width: 300,
          strip_height: 100,
          total_items_placed: 3,
          layouts: [],
          unplaced_item_ids: [],
        };
      }
      throw new Error(`Unexpected IPC command: ${cmd}`);
    });

    const result = await runNestingWorkflow([
      {
        id: 'saved-part-1',
        name: 'mat_bich.dxf',
        path: 'D:\\KhachHang\\BanVe\\mat_bich.dxf',
        quantity: 3,
        isFromMultiPart: false,
      } as DxfFile,
    ]);

    expect(result.success).toBe(true);
    expect(invoke).toHaveBeenCalledWith('read_dxf_file', {
      path: 'D:\\KhachHang\\BanVe\\mat_bich.dxf',
    });
    expect(readTextFile).not.toHaveBeenCalled();
  });

  it('routes .dxf reads and writes through Rust IPC in tauriFileService while keeping non-DXF on plugin-fs', async () => {
    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === 'read_dxf_file') return MINIMAL_RECT_DXF;
      if (cmd === 'write_dxf_file') return undefined;
      throw new Error(`Unexpected IPC command: ${cmd}`);
    });
    vi.mocked(readTextFile).mockResolvedValue('{"ok":true}');
    vi.mocked(writeTextFile).mockResolvedValue(undefined);

    const dxfText = await tauriFileService.readTextFile('E:\\Orders\\PartA.DXF');
    expect(dxfText).toBe(MINIMAL_RECT_DXF);
    expect(invoke).toHaveBeenCalledWith('read_dxf_file', { path: 'E:\\Orders\\PartA.DXF' });
    expect(readTextFile).not.toHaveBeenCalled();

    await tauriFileService.writeTextFile('E:\\Orders\\Healed.dxf', MINIMAL_RECT_DXF);
    expect(invoke).toHaveBeenCalledWith('write_dxf_file', {
      path: 'E:\\Orders\\Healed.dxf',
      content: MINIMAL_RECT_DXF,
    });
    expect(writeTextFile).not.toHaveBeenCalled();

    // Non-DXF text files still delegate to plugin-fs
    const jsonText = await tauriFileService.readTextFile('C:\\Temp\\note.json');
    expect(jsonText).toBe('{"ok":true}');
    expect(readTextFile).toHaveBeenCalledWith('C:\\Temp\\note.json');
  });
});
