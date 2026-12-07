import { invoke } from '@tauri-apps/api/core';
import { readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';
import type { IFileService } from '@smart-cut/core/interfaces';
import { notifyTauriExternalFileMutation } from './TauriDatabase';
import { loadStoredSaasSession } from './web/saasApiClient';

function isDxfPath(path: string): boolean {
  return /\.dxf$/i.test(path.trim());
}

async function resolvePath(rawPath: string): Promise<string> {
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('vfs://workspace/')) {
    return trimmed;
  }
  const session = loadStoredSaasSession();
  return invoke<string>('resolve_or_materialize_vfs_path', {
    path: trimmed,
    token: session?.accessToken ?? null,
  });
}

export const tauriFileService: IFileService = {
  async readTextFile(path: string): Promise<string> {
    const resolved = await resolvePath(path);
    return isDxfPath(resolved)
      ? invoke<string>('read_dxf_file', { path: resolved })
      : readTextFile(resolved);
  },
  async writeTextFile(path: string, content: string): Promise<void> {
    const resolved = await resolvePath(path);
    if (isDxfPath(resolved)) {
      await invoke<void>('write_dxf_file', { path: resolved, content });
    } else {
      await writeTextFile(resolved, content);
    }
    notifyTauriExternalFileMutation();
  },
};
