import type { IFileService } from './interfaces/IFileService';

let _fileService: IFileService | null = null;

export function initFileService(fs: IFileService): void {
  _fileService = fs;
  console.log('FileService adapter initialized');
}

export function getFileService(): IFileService {
  if (!_fileService) throw new Error('@smart-cut/core: FileService not initialized. Call initFileService() first.');
  return _fileService;
}
