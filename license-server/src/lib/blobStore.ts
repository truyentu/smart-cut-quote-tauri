export interface BlobMetadata {
  size: number;
  contentType: string;
  etag?: string;
}

export interface BlobObject extends BlobMetadata {
  body: ReadableStream<Uint8Array>;
}

export interface IBlobStore {
  put(
    key: string,
    data: Uint8Array,
    options?: { contentType?: string; etag?: string },
  ): Promise<void>;
  get(key: string): Promise<BlobObject | null>;
  head(key: string): Promise<BlobMetadata | null>;
  delete(key: string): Promise<void>;
}

// 512 KB per chunk — safely under Cloudflare D1's 1 MB statement/row limit.
export const D1_BLOB_CHUNK_BYTES = 512 * 1024;

function normalizeD1BlobBytes(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) {
    return raw;
  }
  if (raw instanceof ArrayBuffer) {
    return new Uint8Array(raw);
  }
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  if (Array.isArray(raw)) {
    return Uint8Array.from(raw as number[]);
  }
  throw new Error('Unexpected D1 BLOB representation');
}

export class R2BlobStore implements IBlobStore {
  constructor(private readonly bucket: R2Bucket) {}

  async put(
    key: string,
    data: Uint8Array,
    options?: { contentType?: string; etag?: string },
  ): Promise<void> {
    const contentType = options?.contentType || 'application/octet-stream';
    const exactBuffer = data.slice().buffer;
    await this.bucket.put(key, exactBuffer, {
      httpMetadata: { contentType },
      customMetadata: options?.etag ? { sha256: options.etag } : undefined,
    });
  }

  async get(key: string): Promise<BlobObject | null> {
    const obj = await this.bucket.get(key);
    if (!obj) return null;
    return {
      body: obj.body as ReadableStream<Uint8Array>,
      size: obj.size,
      contentType: obj.httpMetadata?.contentType || 'application/octet-stream',
      etag: obj.customMetadata?.sha256 || obj.etag,
    };
  }

  async head(key: string): Promise<BlobMetadata | null> {
    const meta = await this.bucket.head(key);
    if (!meta) return null;
    return {
      size: meta.size,
      contentType: meta.httpMetadata?.contentType || 'application/octet-stream',
      etag: meta.customMetadata?.sha256 || meta.etag,
    };
  }

  async delete(key: string): Promise<void> {
    await this.bucket.delete(key);
  }
}

export class D1BlobStore implements IBlobStore {
  constructor(
    private readonly db: D1Database,
    private readonly chunkSize: number = D1_BLOB_CHUNK_BYTES,
  ) {}

  async put(
    key: string,
    data: Uint8Array,
    options?: { contentType?: string; etag?: string },
  ): Promise<void> {
    const contentType = options?.contentType || 'application/octet-stream';
    const etag = options?.etag ?? null;
    const now = Math.floor(Date.now() / 1000);
    const totalBytes = data.byteLength;
    const totalChunks = Math.max(1, Math.ceil(totalBytes / this.chunkSize));

    const statements: D1PreparedStatement[] = [
      this.db.prepare('DELETE FROM saas_blob_chunks WHERE blob_key = ?').bind(key),
    ];

    for (let idx = 0; idx < totalChunks; idx++) {
      const start = idx * this.chunkSize;
      const end = Math.min(totalBytes, start + this.chunkSize);
      // Slice into a standalone ArrayBuffer so D1 never binds the full backing ArrayBuffer
      const chunkBuffer = data.slice(start, end).buffer;
      statements.push(
        this.db
          .prepare(
            `INSERT INTO saas_blob_chunks (
               blob_key, chunk_index, total_chunks, total_bytes, content_type, etag, data, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(key, idx, totalChunks, totalBytes, contentType, etag, chunkBuffer, now),
      );
    }

    await this.db.batch(statements);
  }

  async head(key: string): Promise<BlobMetadata | null> {
    const row = await this.db
      .prepare(
        `SELECT total_bytes, content_type, etag
         FROM saas_blob_chunks
         WHERE blob_key = ? AND chunk_index = 0`,
      )
      .bind(key)
      .first<{ total_bytes: number; content_type: string; etag: string | null }>();
    if (!row) return null;
    return {
      size: row.total_bytes,
      contentType: row.content_type || 'application/octet-stream',
      etag: row.etag ?? undefined,
    };
  }

  async get(key: string): Promise<BlobObject | null> {
    const first = await this.db
      .prepare(
        `SELECT total_chunks, total_bytes, content_type, etag
         FROM saas_blob_chunks
         WHERE blob_key = ? AND chunk_index = 0`,
      )
      .bind(key)
      .first<{
        total_chunks: number;
        total_bytes: number;
        content_type: string;
        etag: string | null;
      }>();
    if (!first) return null;

    const db = this.db;
    const totalChunks = first.total_chunks;
    let nextChunk = 0;

    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (nextChunk >= totalChunks) {
          controller.close();
          return;
        }
        const idx = nextChunk++;
        const row = await db
          .prepare('SELECT data FROM saas_blob_chunks WHERE blob_key = ? AND chunk_index = ?')
          .bind(key, idx)
          .first<{ data: unknown }>();
        if (!row) {
          controller.error(new Error(`Missing blob chunk ${idx}/${totalChunks} for ${key}`));
          return;
        }
        const bytes = normalizeD1BlobBytes(row.data);
        if (bytes.byteLength > 0) {
          controller.enqueue(bytes);
        }
        if (nextChunk >= totalChunks) {
          controller.close();
        }
      },
    });

    return {
      body,
      size: first.total_bytes,
      contentType: first.content_type || 'application/octet-stream',
      etag: first.etag ?? undefined,
    };
  }

  async delete(key: string): Promise<void> {
    await this.db.prepare('DELETE FROM saas_blob_chunks WHERE blob_key = ?').bind(key).run();
  }
}

/**
 * Zero-downtime tiered blob store for seamless D1BlobStore -> R2BlobStore upgrades:
 * - Reads/heads from R2 first, falling back transparently to D1 `saas_blob_chunks` for
 *   any workspaces stored before `WORKSPACE_BUCKET` was enabled on the account.
 * - Writes new/updated blobs to R2 and removes superseded D1 fallback chunks so D1
 *   never retains stale snapshot revisions or wasted chunk rows.
 */
export class TieredBlobStore implements IBlobStore {
  constructor(
    private readonly primary: IBlobStore,
    private readonly fallback: IBlobStore,
  ) {}

  async put(
    key: string,
    data: Uint8Array,
    options?: { contentType?: string; etag?: string },
  ): Promise<void> {
    await this.primary.put(key, data, options);
    await this.fallback.delete(key).catch(() => {});
  }

  async get(key: string): Promise<BlobObject | null> {
    const primaryObj = await this.primary.get(key);
    if (primaryObj) {
      return primaryObj;
    }
    return this.fallback.get(key);
  }

  async head(key: string): Promise<BlobMetadata | null> {
    const primaryMeta = await this.primary.head(key);
    if (primaryMeta) {
      return primaryMeta;
    }
    return this.fallback.head(key);
  }

  async delete(key: string): Promise<void> {
    await Promise.all([
      this.primary.delete(key),
      this.fallback.delete(key).catch(() => {}),
    ]);
  }
}

export function createBlobStore(env: {
  DB: D1Database;
  WORKSPACE_BUCKET?: R2Bucket;
}): IBlobStore {
  const d1Fallback = new D1BlobStore(env.DB);
  if (env.WORKSPACE_BUCKET) {
    return new TieredBlobStore(new R2BlobStore(env.WORKSPACE_BUCKET), d1Fallback);
  }
  return d1Fallback;
}
