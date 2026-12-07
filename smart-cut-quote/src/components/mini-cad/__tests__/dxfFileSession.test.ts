import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { exportDxfCopy, loadDxf, confirmDxfSource, type DxfIO } from '../dxfFileSession';
import { translateEntity } from '../session';
vi.stubGlobal('crypto', webcrypto);
const plate = readFileSync('../debug_output/cad-mvp/dxf-open-20261118/fixtures-verified/01-plate-100x60-hole-r10.dxf', 'utf8');
function disk() {
  const files = new Map([['original.dxf', plate]]);
  const io: DxfIO = { read: vi.fn(async p => files.get(p)!), create: vi.fn(async (_id, content) => { files.set('copy.dxf', content); return { path: 'copy.dxf', content }; }) };
  return { files, io };
}
describe('DXF copy IO: source independent of editable projection', () => {
  it('hashes actual source, verifies exact actual copy/readback and leaves original untouched', async () => {
    const { files, io } = disk(); const loaded = await loadDxf('original.dxf', io); const source = await confirmDxfSource(loaded, io);
    expect(source.sha256).toBe('39bca030d5ebb12e02f734c93dbd2c79f81963eb667d83b73f96bcab96645843');
    const edited = source.document.entities.map(e => translateEntity(e, { x: 10, y: 20 })!);
    const result = await exportDxfCopy(source, edited, io);
    expect(files.get('original.dxf')).toBe(plate); expect(result.path).toBe('copy.dxf');
    expect(result.sha256).not.toBe(source.sha256);
    expect((await loadDxf(result.path, io)).document?.entities[4]).toMatchObject({ center: { x: 60, y: 50 } });
  });
  it('rejects changed source before confirmation or export without invoking create', async () => {
    const { files, io } = disk(); const loaded = await loadDxf('original.dxf', io); const source = await confirmDxfSource(loaded, io);
    files.set('original.dxf', plate + '\n');
    await expect(confirmDxfSource(loaded, io)).rejects.toThrow(/nguồn/);
    await expect(exportDxfCopy(source, source.document.entities, io)).rejects.toThrow(/nguồn/);
    expect(io.create).not.toHaveBeenCalled();
  });
  it.each(['returned', 'disk', 'source-after', 'path', 'failure'])('rejects %s persistence failure without mutating source document', async mode => {
    const { files, io } = disk(); const source = await confirmDxfSource(await loadDxf('original.dxf', io), io);
    const snapshot = JSON.stringify(source);
    io.create = async (_id, content) => {
      if (mode === 'failure') throw new Error('disk full');
      files.set('copy.dxf', mode === 'disk' ? content + '\n' : content);
      if (mode === 'source-after') files.set('original.dxf', plate + '\n');
      return { path: mode === 'path' ? 'original.dxf' : 'copy.dxf', content: mode === 'returned' ? 'corrupt' : content };
    };
    await expect(exportDxfCopy(source, source.document.entities, io)).rejects.toThrow();
    expect(JSON.stringify(source)).toBe(snapshot);
  });
  it('does not publish a stale result after an async document change', async () => {
    const { io } = disk(); let current = true; const create = io.create;
    io.create = async (...args) => { const result = await create(...args); current = false; return result; };
    await expect(exportDxfCopy(null, [], io, () => { if (!current) throw new Error('stale'); })).rejects.toThrow('stale');
  });
});
