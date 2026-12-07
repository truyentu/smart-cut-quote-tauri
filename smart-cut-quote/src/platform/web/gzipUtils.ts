const DEFAULT_MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024; // 100 MB safety ceiling

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const exact = bytes.slice().buffer;
  const digest = await crypto.subtle.digest('SHA-256', exact);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function gzipCompress(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  const writePromise = (async () => {
    await writer.write(data.slice().buffer);
    await writer.close();
  })();

  const abPromise = new Response(cs.readable).arrayBuffer();
  const [, ab] = await Promise.all([writePromise, abPromise]);
  return new Uint8Array(ab);
}

export async function gzipDecompress(
  gzData: Uint8Array,
  maxUncompressedBytes: number = DEFAULT_MAX_UNCOMPRESSED_BYTES,
): Promise<Uint8Array> {
  if (gzData.byteLength < 18 || gzData[0] !== 0x1f || gzData[1] !== 0x8b) {
    throw new Error('Dữ liệu nén gzip không hợp lệ.');
  }

  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  const writeTask = (async () => {
    await writer.write(gzData.slice().buffer);
    await writer.close();
  })();

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        total += value.byteLength;
        if (total > maxUncompressedBytes) {
          await reader.cancel();
          throw new Error('Bản chụp dữ liệu giải nén vượt quá giới hạn an toàn 100 MB.');
        }
        chunks.push(value);
      }
    }
  } finally {
    await writeTask.catch(() => {});
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}
