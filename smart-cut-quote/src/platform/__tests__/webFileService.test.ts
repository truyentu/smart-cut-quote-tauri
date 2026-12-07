import { describe, it, expect, beforeEach } from 'vitest';
import { WebFileService } from '../web/WebFileService';
import { getPlatformMode, setPlatformModeForTests } from '../runtime';

describe('Platform Runtime & WebFileService (vfs://)', () => {
  let vfs: WebFileService;

  beforeEach(() => {
    setPlatformModeForTests(null);
    vfs = new WebFileService({ disableIndexedDb: true });
  });

  it('defaults to tauri mode in Vitest unless overridden to web', () => {
    expect(getPlatformMode()).toBe('tauri');
    setPlatformModeForTests('web');
    expect(getPlatformMode()).toBe('web');
  });

  it('ingests text files into deterministic vfs://workspace/<sha256>/<name> paths and reads them back', async () => {
    const dxf = '0\nSECTION\n2\nENTITIES\n0\nEOF\n';
    const path = await vfs.ingestTextFile('Bracket A.dxf', dxf);
    expect(path).toMatch(/^vfs:\/\/workspace\/[0-9a-f]{64}\/Bracket_A\.dxf$/);
    expect(await vfs.readTextFile(path)).toBe(dxf);
  });

  it('supports MiniCAD createCadPartCopy, replaceCadFile, and binary image storage', async () => {
    const created = await vfs.createCadPartCopy('req-1', '0\nEOF\n');
    expect(created.path).toMatch(/^vfs:\/\/workspace\//);
    expect(created.content).toBe('0\nEOF\n');

    const updatedContent = '0\nSECTION\n0\nENDSEC\n0\nEOF\n';
    const replaced = await vfs.replaceCadFile(created.path, 'req-2', updatedContent);
    expect(replaced.path).toBe(created.path);
    expect(await vfs.readTextFile(created.path)).toBe(updatedContent);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const imgPath = await vfs.ingestBinaryFile('part.png', pngBytes);
    expect(Array.from(await vfs.readBinaryFile(imgPath))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });
});
