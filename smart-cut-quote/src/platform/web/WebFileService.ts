import type { IExtendedFileService } from '../types';
import { sha256Hex } from './gzipUtils';

const IDB_NAME = 'smartcut_vfs_v1';
const IDB_STORE = 'files';

interface StoredVfsEntry {
  path: string;
  bytes: Uint8Array;
  updatedAt: number;
}

function sanitizeFileName(raw: string): string {
  const base = raw.split(/[/\\]/).pop() || 'part.dxf';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned.length > 0 ? cleaned : 'part.dxf';
}

export class WebFileService implements IExtendedFileService {
  private readonly memory = new Map<string, Uint8Array>();
  private readonly disableIndexedDb: boolean;
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private readonly mutationListeners = new Set<(path: string) => void>();
  private remoteResolver: ((path: string) => Promise<Uint8Array | null>) | null = null;

  constructor(options?: { disableIndexedDb?: boolean }) {
    this.disableIndexedDb = Boolean(options?.disableIndexedDb) || typeof indexedDB === 'undefined';
  }

  subscribeMutations(listener: (path: string) => void): () => void {
    this.mutationListeners.add(listener);
    return () => {
      this.mutationListeners.delete(listener);
    };
  }

  setRemoteFallbackResolver(resolver: ((path: string) => Promise<Uint8Array | null>) | null): void {
    this.remoteResolver = resolver;
  }

  private notifyMutation(path: string): void {
    for (const listener of this.mutationListeners) {
      try {
        listener(path);
      } catch {
        // Ignore observer errors
      }
    }
  }

  private openIdb(): Promise<IDBDatabase | null> {
    if (this.disableIndexedDb) return Promise.resolve(null);
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve) => {
        try {
          const req = indexedDB.open(IDB_NAME, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) {
              db.createObjectStore(IDB_STORE, { keyPath: 'path' });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }
    return this.dbPromise;
  }

  private async persistEntry(
    path: string,
    bytes: Uint8Array,
    options?: { silent?: boolean },
  ): Promise<void> {
    const copy = new Uint8Array(bytes);
    this.memory.set(path, copy);
    const db = await this.openIdb();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put({
          path,
          bytes: copy,
          updatedAt: Date.now(),
        } satisfies StoredVfsEntry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
    if (!options?.silent) {
      this.notifyMutation(path);
    }
  }

  async putSilentEntry(path: string, bytes: Uint8Array): Promise<void> {
    await this.persistEntry(path, bytes, { silent: true });
  }

  async deleteSilentEntry(path: string): Promise<void> {
    this.memory.delete(path);
    const db = await this.openIdb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(path);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async clearAllSilent(): Promise<void> {
    this.memory.clear();
    const db = await this.openIdb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async listStoredEntries(): Promise<Array<{ path: string; bytes: Uint8Array }>> {
    const merged = new Map<string, Uint8Array>();
    const db = await this.openIdb();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).getAll();
        req.onsuccess = () => {
          const rows = (req.result as StoredVfsEntry[] | undefined) || [];
          for (const row of rows) {
            if (row?.path && row?.bytes) {
              const copy = new Uint8Array(row.bytes);
              merged.set(row.path, copy);
              if (!this.memory.has(row.path)) {
                this.memory.set(row.path, copy);
              }
            }
          }
          resolve();
        };
        req.onerror = () => resolve();
      });
    }
    for (const [path, bytes] of this.memory.entries()) {
      merged.set(path, new Uint8Array(bytes));
    }
    return Array.from(merged.entries()).map(([path, bytes]) => ({ path, bytes }));
  }

  private async loadEntry(path: string): Promise<Uint8Array | null> {
    const cached = this.memory.get(path);
    if (cached) return cached;
    const db = await this.openIdb();
    if (db) {
      const fromIdb = await new Promise<Uint8Array | null>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(path);
        req.onsuccess = () => {
          const entry = req.result as StoredVfsEntry | undefined;
          if (entry?.bytes) {
            const copy = new Uint8Array(entry.bytes);
            this.memory.set(path, copy);
            resolve(copy);
          } else {
            resolve(null);
          }
        };
        req.onerror = () => resolve(null);
      });
      if (fromIdb) return fromIdb;
    }

    if (this.remoteResolver && path.startsWith('vfs://')) {
      const resolved = await this.remoteResolver(path);
      if (resolved) {
        await this.putSilentEntry(path, resolved);
        return resolved;
      }
    }

    return null;
  }

  async ingestBinaryFile(fileName: string, data: Uint8Array): Promise<string> {
    const hash = await sha256Hex(data);
    const safeName = sanitizeFileName(fileName);
    const vfsPath = `vfs://workspace/${hash}/${safeName}`;
    await this.persistEntry(vfsPath, data);
    return vfsPath;
  }

  async ingestTextFile(fileName: string, content: string): Promise<string> {
    const bytes = new TextEncoder().encode(content);
    return this.ingestBinaryFile(fileName, bytes);
  }

  async readBinaryFile(path: string): Promise<Uint8Array> {
    const found = await this.loadEntry(path);
    if (!found) {
      throw new Error(`Không tìm thấy file trong bộ nhớ trình duyệt: ${path}`);
    }
    return new Uint8Array(found);
  }

  async writeBinaryFile(path: string, data: Uint8Array): Promise<void> {
    await this.persistEntry(path, data);
  }

  async readTextFile(path: string): Promise<string> {
    const bytes = await this.readBinaryFile(path);
    return new TextDecoder('utf-8').decode(bytes);
  }

  async writeTextFile(path: string, content: string): Promise<void> {
    await this.persistEntry(path, new TextEncoder().encode(content));
  }

  async createCadPartCopy(requestId: string, content: string): Promise<{ path: string; content: string }> {
    const safeReq = sanitizeFileName(requestId || crypto.randomUUID());
    const bytes = new TextEncoder().encode(content);
    const hash = await sha256Hex(bytes);
    const vfsPath = `vfs://workspace/${hash}/${safeReq}.dxf`;
    await this.persistEntry(vfsPath, bytes);
    return { path: vfsPath, content };
  }

  async createCadSelectedCopy(
    targetPath: string,
    requestId: string,
    content: string,
  ): Promise<{ path: string; content: string }> {
    const bytes = new TextEncoder().encode(content);
    const hash = await sha256Hex(bytes);
    const finalPath = targetPath.startsWith('vfs://')
      ? targetPath
      : `vfs://workspace/${hash}/${sanitizeFileName(targetPath || requestId)}`;
    await this.persistEntry(finalPath, bytes);
    if (typeof document !== 'undefined') {
      const downloadName = sanitizeFileName(targetPath.split('/').pop() || 'drawing.dxf');
      const blob = new Blob([content], { type: 'application/dxf;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = downloadName;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
    return { path: finalPath, content };
  }

  async replaceCadFile(path: string, _requestId: string, content: string): Promise<{ path: string; content: string }> {
    await this.writeTextFile(path, content);
    return { path, content };
  }
}
