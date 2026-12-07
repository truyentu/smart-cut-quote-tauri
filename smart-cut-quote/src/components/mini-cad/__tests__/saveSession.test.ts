import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { confirmDxfSource, loadDxf, saveDxf, type DxfIO } from '../dxfFileSession';
import { translateEntity } from '../session';

vi.stubGlobal('crypto', webcrypto);

const plate = readFileSync('../debug_output/cad-mvp/dxf-open-20261118/fixtures-verified/01-plate-100x60-hole-r10.dxf', 'utf8');

function disk() {
  const files = new Map([['original.dxf', plate]]);
  const io: DxfIO = {
    read: vi.fn(async path => files.get(path)!),
    create: vi.fn(async (_id, content) => {
      files.set('saved-as.dxf', content);
      return { path: 'saved-as.dxf', content };
    }),
    replace: vi.fn(async (path, _id, content) => {
      files.set(path, content);
      return { path, content };
    }),
  };
  return { files, io };
}

describe('DXF managed Save and Save As', () => {
  it('saves a managed path, verifies readback, and returns the new saved source', async () => {
    const { files, io } = disk();
    const source = await confirmDxfSource(await loadDxf('original.dxf', io), io);
    const edited = source.document.entities.map(entity => translateEntity(entity, { x: 10, y: 20 })!);
    const saved = await saveDxf(source, edited, io, { mode: 'save', targetPath: 'original.dxf' });

    expect(io.replace).toHaveBeenCalledTimes(1);
    expect(saved.path).toBe('original.dxf');
    expect(saved.sha256).not.toBe(source.sha256);
    expect(files.get('original.dxf')).toBe(saved.document.content);
    expect(saved.document.entities[4]).toMatchObject({ center: { x: 60, y: 50 } });
  });

  it('Save As creates a new path and leaves the original source bytes untouched', async () => {
    const { files, io } = disk();
    const source = await confirmDxfSource(await loadDxf('original.dxf', io), io);
    const edited = source.document.entities.map(entity => translateEntity(entity, { x: 10, y: 20 })!);
    const saved = await saveDxf(source, edited, io, { mode: 'save-as', targetPath: 'saved-as.dxf' });

    expect(io.create).toHaveBeenCalledTimes(1);
    expect(saved.path).toBe('saved-as.dxf');
    expect(files.get('original.dxf')).toBe(plate);
    expect(saved.document.entities[4]).toMatchObject({ center: { x: 60, y: 50 } });
  });

  it('does not publish a stale result after the persistence callback reports a newer revision', async () => {
    const { io } = disk();
    const source = await confirmDxfSource(await loadDxf('original.dxf', io), io);
    const edited = source.document.entities.map(entity => translateEntity(entity, { x: 10, y: 20 })!);
    let current = true;
    io.replace = vi.fn(async (path, _id, content) => {
      current = false;
      return { path, content };
    });
    await expect(saveDxf(source, edited, io, {
      mode: 'save',
      targetPath: 'original.dxf',
      assertCurrent: () => { if (!current) throw new Error('stale revision'); },
    })).rejects.toThrow('stale revision');
    expect(source.path).toBe('original.dxf');
  });

  it('refuses a changed source before any persistence operation', async () => {
    const { files, io } = disk();
    const source = await confirmDxfSource(await loadDxf('original.dxf', io), io);
    files.set('original.dxf', 'external edit');
    await expect(saveDxf(source, source.document.entities, io, { mode: 'save', targetPath: source.path })).rejects.toThrow('File nguồn');
    expect(io.replace).not.toHaveBeenCalled();
    expect(io.create).not.toHaveBeenCalled();
    expect(files.get(source.path)).toBe('external edit');
  });

  it('refuses a stale revision before writing', async () => {
    const { files, io } = disk();
    const source = await confirmDxfSource(await loadDxf('original.dxf', io), io);
    await expect(saveDxf(source, source.document.entities, io, {
      mode: 'save', targetPath: source.path, assertCurrent: () => { throw new Error('stale revision'); },
    })).rejects.toThrow('stale revision');
    expect(io.replace).not.toHaveBeenCalled();
    expect(files.get(source.path)).toBe(plate);
  });

  it.each(['wrong-path', 'wrong-returned-content', 'wrong-disk-content'] as const)('rejects %s and retains the prior source receipt', async fault => {
    const { files, io } = disk();
    const source = await confirmDxfSource(await loadDxf('original.dxf', io), io);
    const receipt = { path: source.path, sha256: source.sha256 };
    io.create = vi.fn(async (_id, content) => {
      files.set('saved-as.dxf', fault === 'wrong-disk-content' ? 'corrupt output' : content);
      return { path: fault === 'wrong-path' ? 'other.dxf' : 'saved-as.dxf', content: fault === 'wrong-returned-content' ? 'corrupt output' : content };
    });
    await expect(saveDxf(source, source.document.entities, io, { mode: 'save-as', targetPath: 'saved-as.dxf' })).rejects.toThrow('Save:');
    expect({ path: source.path, sha256: source.sha256 }).toEqual(receipt);
    expect(files.get(source.path)).toBe(plate);
  });

  it('can retry Save As after publication failure without changing the source', async () => {
    const { files, io } = disk();
    const source = await confirmDxfSource(await loadDxf('original.dxf', io), io);
    vi.mocked(io.create).mockRejectedValueOnce(new Error('destination exists'));
    await expect(saveDxf(source, source.document.entities, io, { mode: 'save-as', targetPath: 'saved-as.dxf' })).rejects.toThrow('destination exists');
    expect(files.has('saved-as.dxf')).toBe(false);
    const saved = await saveDxf(source, source.document.entities, io, { mode: 'save-as', targetPath: 'saved-as.dxf' });
    expect(saved.managed).toBe(true);
    expect(saved.path).toBe('saved-as.dxf');
    expect(files.get(source.path)).toBe(plate);
  });
});
