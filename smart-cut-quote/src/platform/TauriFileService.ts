import { readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';
import type { IFileService } from '@smart-cut/core/interfaces';

export const tauriFileService: IFileService = {
  readTextFile: (path: string) => readTextFile(path),
  writeTextFile: (path: string, content: string) => writeTextFile(path, content),
};
