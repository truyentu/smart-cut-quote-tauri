/**
 * Standards-Compliant PKZIP (APPNOTE 6.3.x) Archive Packer & Verifying Extractor
 *
 * - Supports UTF-8 Vietnamese/Unicode entry filenames via General Purpose Bit 11 (EFS `0x0800`)
 * - Uses native Web `CompressionStream('deflate-raw')` / `DecompressionStream('deflate-raw')`
 *   (falling back to Method `0` STORE when uncompressed bytes are smaller or empty)
 * - Computes & verifies IEEE 802.3 CRC-32 (`0xEDB88320`) on every entry
 * - Automatically deduplicates colliding filenames inside the archive (`_2`, `_3`, ...)
 */

const LOCAL_FILE_HEADER_SIG = 0x04034b50;
const CENTRAL_DIR_HEADER_SIG = 0x02014b50;
const END_OF_CENTRAL_DIR_SIG = 0x06054b50;
const UTF8_EFS_FLAG = 0x0800;
const DEFAULT_MAX_EXTRACT_BYTES = 200 * 1024 * 1024; // 200 MB zip-bomb safety ceiling

const CRC32_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.byteLength; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipInputEntry {
  fileName: string;
  content: string | Uint8Array;
  modifiedAt?: Date;
}

export interface ZipExtractedEntry {
  fileName: string;
  bytes: Uint8Array;
  crc32: number;
  compressionMethod: number;
  text: () => string;
}

function encodeDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function sanitizeZipEntryPath(rawName: string): string {
  const normalized = rawName
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) =>
      seg
        .replace(/[:*?"<>|\x00-\x1f]/g, '_')
        .replace(/^\.+$/, '_')
        .trim(),
    )
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .join('/');
  return normalized || 'part.dxf';
}

function deduplicateEntryFileName(rawName: string, usedLower: Set<string>): string {
  const clean = sanitizeZipEntryPath(rawName);
  if (!usedLower.has(clean.toLowerCase())) {
    usedLower.add(clean.toLowerCase());
    return clean;
  }

  const dotIdx = clean.lastIndexOf('.');
  const stem = dotIdx > 0 ? clean.slice(0, dotIdx) : clean;
  const ext = dotIdx > 0 ? clean.slice(dotIdx) : '';
  let counter = 2;
  while (usedLower.has(`${stem}_${counter}${ext}`.toLowerCase())) {
    counter++;
  }
  const resolved = `${stem}_${counter}${ext}`;
  usedLower.add(resolved.toLowerCase());
  return resolved;
}

async function deflateRawCompress(raw: Uint8Array): Promise<Uint8Array | null> {
  if (raw.byteLength === 0 || typeof CompressionStream === 'undefined') {
    return null;
  }
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    const writeTask = (async () => {
      await writer.write(raw.slice().buffer);
      await writer.close();
    })();
    const abTask = new Response(cs.readable).arrayBuffer();
    const [, ab] = await Promise.all([writeTask, abTask]);
    return new Uint8Array(ab);
  } catch {
    return null;
  }
}

async function deflateRawDecompress(
  compressed: Uint8Array,
  maxBytes: number,
): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Trình duyệt / môi trường không hỗ trợ DecompressionStream deflate-raw.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const writeTask = (async () => {
    await writer.write(compressed.slice().buffer);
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
        if (total > maxBytes) {
          await reader.cancel();
          throw new Error('Dung lượng giải nén tệp ZIP vượt quá giới hạn an toàn.');
        }
        chunks.push(value);
      }
    }
  } finally {
    await writeTask.catch(() => {});
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function buildZipArchive(entries: readonly ZipInputEntry[]): Promise<Uint8Array> {
  if (entries.length > 0xffff) {
    throw new Error('Số lượng tệp trong một gói ZIP vượt quá giới hạn 65,535 tệp.');
  }

  const encoder = new TextEncoder();
  const usedNames = new Set<string>();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let localOffset = 0;

  for (const entry of entries) {
    const uniqueName = deduplicateEntryFileName(entry.fileName, usedNames);
    const nameBytes = encoder.encode(uniqueName);
    const rawBytes =
      typeof entry.content === 'string'
        ? encoder.encode(entry.content)
        : new Uint8Array(entry.content);

    const crc32 = computeCrc32(rawBytes);
    const deflated = await deflateRawCompress(rawBytes);
    const useDeflate = deflated !== null && deflated.byteLength < rawBytes.byteLength;
    const payloadBytes = useDeflate ? deflated : rawBytes;
    const compressionMethod = useDeflate ? 8 : 0;
    const { dosTime, dosDate } = encodeDosDateTime(entry.modifiedAt ?? new Date());

    // Local File Header (30 bytes + nameBytes)
    const localHeader = new Uint8Array(30 + nameBytes.byteLength);
    const lhv = new DataView(localHeader.buffer);
    lhv.setUint32(0, LOCAL_FILE_HEADER_SIG, true);
    lhv.setUint16(4, 20, true); // Version needed to extract (2.0)
    lhv.setUint16(6, UTF8_EFS_FLAG, true); // Bit 11 = UTF-8 filename
    lhv.setUint16(8, compressionMethod, true);
    lhv.setUint16(10, dosTime, true);
    lhv.setUint16(12, dosDate, true);
    lhv.setUint32(14, crc32, true);
    lhv.setUint32(18, payloadBytes.byteLength, true);
    lhv.setUint32(22, rawBytes.byteLength, true);
    lhv.setUint16(26, nameBytes.byteLength, true);
    lhv.setUint16(28, 0, true); // Extra field length
    localHeader.set(nameBytes, 30);

    // Central Directory File Header (46 bytes + nameBytes)
    const centralHeader = new Uint8Array(46 + nameBytes.byteLength);
    const chv = new DataView(centralHeader.buffer);
    chv.setUint32(0, CENTRAL_DIR_HEADER_SIG, true);
    chv.setUint16(4, 20, true); // Version made by (2.0)
    chv.setUint16(6, 20, true); // Version needed to extract (2.0)
    chv.setUint16(8, UTF8_EFS_FLAG, true);
    chv.setUint16(10, compressionMethod, true);
    chv.setUint16(12, dosTime, true);
    chv.setUint16(14, dosDate, true);
    chv.setUint32(16, crc32, true);
    chv.setUint32(20, payloadBytes.byteLength, true);
    chv.setUint32(24, rawBytes.byteLength, true);
    chv.setUint16(28, nameBytes.byteLength, true);
    chv.setUint16(30, 0, true); // Extra field length
    chv.setUint16(32, 0, true); // File comment length
    chv.setUint16(34, 0, true); // Disk number start
    chv.setUint16(36, 0, true); // Internal file attributes
    chv.setUint32(38, 0, true); // External file attributes
    chv.setUint32(42, localOffset, true);
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, payloadBytes);
    centralParts.push(centralHeader);
    localOffset += localHeader.byteLength + payloadBytes.byteLength;
  }

  const centralDirSize = centralParts.reduce((sum, p) => sum + p.byteLength, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, END_OF_CENTRAL_DIR_SIG, true);
  ev.setUint16(4, 0, true); // Disk number
  ev.setUint16(6, 0, true); // Central dir start disk
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralDirSize, true);
  ev.setUint32(16, localOffset, true); // Offset of start of central directory
  ev.setUint16(20, 0, true); // Comment length

  const totalSize = localOffset + centralDirSize + eocd.byteLength;
  const archive = new Uint8Array(totalSize);
  let pos = 0;
  for (const p of localParts) {
    archive.set(p, pos);
    pos += p.byteLength;
  }
  for (const p of centralParts) {
    archive.set(p, pos);
    pos += p.byteLength;
  }
  archive.set(eocd, pos);
  return archive;
}

export async function extractZipArchive(
  zipBytes: Uint8Array,
  maxUncompressedBytes: number = DEFAULT_MAX_EXTRACT_BYTES,
): Promise<ZipExtractedEntry[]> {
  if (zipBytes.byteLength < 22) {
    throw new Error('Tệp ZIP không hợp lệ (quá ngắn).');
  }

  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  let eocdOffset = -1;
  const minEocdSearch = Math.max(0, zipBytes.byteLength - 22 - 0xffff);
  for (let pos = zipBytes.byteLength - 22; pos >= minEocdSearch; pos--) {
    if (view.getUint32(pos, true) === END_OF_CENTRAL_DIR_SIG) {
      eocdOffset = pos;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Không tìm thấy bản ghi End of Central Directory trong tệp ZIP.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirSize = view.getUint32(eocdOffset + 12, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);

  if (centralDirOffset + centralDirSize > zipBytes.byteLength) {
    throw new Error('Central Directory của tệp ZIP bị hỏng hoặc cắt cụt.');
  }

  const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
  const results: ZipExtractedEntry[] = [];
  let cdPos = centralDirOffset;
  let cumulativeUncompressed = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (cdPos + 46 > zipBytes.byteLength || view.getUint32(cdPos, true) !== CENTRAL_DIR_HEADER_SIG) {
      throw new Error(`Central Directory entry #${i + 1} không hợp lệ.`);
    }

    const compressionMethod = view.getUint16(cdPos + 10, true);
    const expectedCrc32 = view.getUint32(cdPos + 16, true);
    const compressedSize = view.getUint32(cdPos + 20, true);
    const uncompressedSize = view.getUint32(cdPos + 24, true);
    const nameLen = view.getUint16(cdPos + 28, true);
    const extraLen = view.getUint16(cdPos + 30, true);
    const commentLen = view.getUint16(cdPos + 32, true);
    const localHeaderOffset = view.getUint32(cdPos + 42, true);

    const fileName = utf8Decoder.decode(zipBytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
    cdPos += 46 + nameLen + extraLen + commentLen;

    if (
      localHeaderOffset + 30 > zipBytes.byteLength ||
      view.getUint32(localHeaderOffset, true) !== LOCAL_FILE_HEADER_SIG
    ) {
      throw new Error(`Local File Header của "${fileName}" không hợp lệ.`);
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBytes.byteLength) {
      throw new Error(`Dữ liệu nén của "${fileName}" vượt quá kích thước tệp ZIP.`);
    }

    cumulativeUncompressed += uncompressedSize;
    if (cumulativeUncompressed > maxUncompressedBytes) {
      throw new Error('Tổng dung lượng giải nén của gói ZIP vượt giới hạn an toàn.');
    }

    const compressedSlice = zipBytes.subarray(dataStart, dataEnd);
    let rawBytes: Uint8Array;
    if (compressionMethod === 0) {
      rawBytes = new Uint8Array(compressedSlice);
    } else if (compressionMethod === 8) {
      rawBytes = await deflateRawDecompress(
        compressedSlice,
        maxUncompressedBytes - (cumulativeUncompressed - uncompressedSize),
      );
    } else {
      throw new Error(`Phương thức nén ZIP (${compressionMethod}) không được hỗ trợ cho "${fileName}".`);
    }

    if (rawBytes.byteLength !== uncompressedSize) {
      throw new Error(
        `Kích thước giải nén của "${fileName}" (${rawBytes.byteLength}) không khớp header (${uncompressedSize}).`,
      );
    }

    const actualCrc32 = computeCrc32(rawBytes);
    if (actualCrc32 !== expectedCrc32) {
      throw new Error(
        `Lỗi kiểm tra toàn vẹn CRC-32 trên tệp "${fileName}" (0x${actualCrc32.toString(16)} != 0x${expectedCrc32.toString(16)}).`,
      );
    }

    results.push({
      fileName,
      bytes: rawBytes,
      crc32: actualCrc32,
      compressionMethod,
      text: () => utf8Decoder.decode(rawBytes),
    });
  }

  return results;
}
