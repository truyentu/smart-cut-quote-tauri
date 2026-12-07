import { beforeEach, expect, it, vi } from 'vitest';
import { readTextFile } from '@tauri-apps/plugin-fs';
import { invoke } from '@tauri-apps/api/core';
import { runNestingWorkflow } from '../nestingService';
import type { DxfFile } from '../../types/quote';

vi.mock('@tauri-apps/plugin-fs', () => ({ readTextFile: vi.fn(), writeTextFile: vi.fn(), BaseDirectory: { Desktop: 6 } }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

beforeEach(() => vi.resetAllMocks());

it('nests a single CAD working copy from its verified polygon without picker-scoped filesystem access', async () => {
  vi.mocked(readTextFile).mockRejectedValue('forbidden path');
  vi.mocked(invoke).mockResolvedValue({ computation_time_secs: 0.1, utilization: 0.5, strip_width: 200, strip_height: 100, total_items_placed: 7, layouts: [], unplaced_item_ids: [] });
  const exterior = [[10,20],[110,20],[110,80],[10,80]];
  const holes = [[[50,40],[70,40],[70,60],[50,60]]];
  const result = await runNestingWorkflow([{
    id: 'qa', name: 'qa.dxf', path: 'appdata/cad-parts/working.dxf', quantity: 7,
    isFromMultiPart: false, partPolygon: { exterior, holes },
  } as DxfFile]);
  expect(result.success).toBe(true);
  expect(readTextFile).not.toHaveBeenCalled();
  const payload = JSON.parse((vi.mocked(invoke).mock.calls[0][1] as any).input.json_input);
  expect(payload.items).toHaveLength(1);
  expect(payload.items[0]).toMatchObject({ demand: 7, shape: { type: 'polygon', data: { outer: exterior, inner: holes } } });
});
