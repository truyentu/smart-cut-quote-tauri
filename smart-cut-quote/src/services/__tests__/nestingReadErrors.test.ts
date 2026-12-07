import { beforeEach, expect, it, vi } from 'vitest';
import { readTextFile } from '@tauri-apps/plugin-fs';
import { runNestingWorkflowWithBatching } from '../nestingService';
import type { DxfFile } from '../../types/quote';

vi.mock('@tauri-apps/plugin-fs', () => ({ readTextFile: vi.fn(), writeTextFile: vi.fn(), BaseDirectory: { Desktop: 6 } }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

beforeEach(() => vi.resetAllMocks());

it('preserves a filesystem refusal and batch identity in the user-facing failure', async () => {
  vi.mocked(readTextFile).mockRejectedValue('forbidden path: appdata/cad-parts/working.dxf');
  const result = await runNestingWorkflowWithBatching([{
    id: 'qa', name: 'working.dxf', path: 'appdata/cad-parts/working.dxf', quantity: 7,
    materialGroup: 'Aluminum', materialGrade: '5052', materialThickness: 2,
  } as DxfFile]);
  expect(result.success).toBe(false);
  expect(result.error).toContain('Aluminum-5052-2mm');
  expect(result.error).toContain('forbidden path');
});
