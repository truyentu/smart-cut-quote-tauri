import { getAppPlatform } from '../../platform';
import type { CADEntity } from '../../lib/dxf-editor/types';
import { inspectDxf, verifyDxfCopy, writeDxfCopy, type DxfDocument } from './dxfDocument';
import type { LayerDocument } from './layerDocument';

export interface DxfIO {
  read(path: string): Promise<string>;
  create(requestId: string, content: string): Promise<{ path: string; content: string }>;
  replace?(path: string, requestId: string, content: string): Promise<{ path: string; content: string }>;
}
export const nativeDxfIO: DxfIO = {
  read: path => getAppPlatform().files.readTextFile(path),
  create: (requestId, content) => getAppPlatform().files.createCadPartCopy(requestId, content),
  replace: (path, requestId, content) => getAppPlatform().files.replaceCadFile(path, requestId, content),
};
export function selectedDxfIO(path: string): DxfIO {
  return {
    read: nativeDxfIO.read,
    create: (requestId, content) => getAppPlatform().files.createCadSelectedCopy(path, requestId, content),
  };
}
export interface DxfSource { path: string; sha256: string; document: DxfDocument; managed?: boolean; forgiving?: boolean; stepShas?: string[] }
export type LoadedDxf = Awaited<ReturnType<typeof loadDxf>>;
export interface DxfCopy { path: string; sha256: string; content: string }
export async function sha256(content: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}
export async function loadDxf(path: string, io = nativeDxfIO) {
  const content = await io.read(path);
  if (typeof content !== 'string') throw new Error('Không đọc được DXF');
  return { path, sha256: await sha256(content), ...inspectDxf(content) };
}
async function checkSource(source: { path: string; sha256: string }, io: DxfIO) {
  if (await sha256(await io.read(source.path)) !== source.sha256) throw new Error('File nguồn đã thay đổi trên đĩa. Giữ bản vẽ hiện tại; mở lại file nguồn để kiểm tra.');
}
export async function confirmDxfSource(loaded: LoadedDxf, io = nativeDxfIO): Promise<DxfSource> {
  if (!loaded.document) throw new Error(loaded.issues.join('; '));
  await checkSource(loaded, io);
  return { path: loaded.path, sha256: loaded.sha256, document: loaded.document };
}

export type DxfSaveOptions = {
  mode: 'save' | 'save-as';
  targetPath: string;
  assertCurrent?: () => void;
  layers?: LayerDocument;
};

/** Save a verified DXF revision. Save replaces only an already-managed path; Save As is create-only. */
export async function saveDxf(source: DxfSource | null, entities: CADEntity[], io: DxfIO, options: DxfSaveOptions): Promise<DxfSource> {
  const assertCurrent = options.assertCurrent ?? (() => {});
  if (options.mode === 'save' && !source) throw new Error('Save cần một bản DXF đã có path; dùng Save As cho bản vẽ mới.');
  if (options.mode === 'save' && source && options.targetPath.replace(/\\/g, '/').toLowerCase() !== source.path.replace(/\\/g, '/').toLowerCase()) {
    throw new Error('Save chỉ được ghi đúng managed path hiện tại.');
  }
  const captured = structuredClone(entities), layers = options.layers ? structuredClone(options.layers) : source?.document.layers;
  const content = writeDxfCopy(source?.document ?? null, captured, layers);
  verifyDxfCopy(captured, content, layers);
  if (source) await checkSource(source, io);
  assertCurrent();
  const requestId = crypto.randomUUID();
  let result: { path: string; content: string };
  if (options.mode === 'save') {
    if (!io.replace) throw new Error('Save cần backend replace an toàn; dùng Save As để tạo file mới.');
    result = await io.replace(source!.path, requestId, content);
  } else {
    result = await io.create(requestId, content);
  }
  if (!result.path || result.path.replace(/\\/g, '/').toLowerCase() !== options.targetPath.replace(/\\/g, '/').toLowerCase() || result.content !== content) {
    throw new Error('Save: path/readback trả về không hợp lệ; bản vẽ trong bộ nhớ được giữ nguyên.');
  }
  assertCurrent();
  const actual = await io.read(result.path);
  if (actual !== content) throw new Error('Save: nội dung trên đĩa khác revision đã ghi.');
  verifyDxfCopy(captured, actual, layers);
  if (source && options.mode === 'save-as') await checkSource(source, io);
  const inspected = inspectDxf(actual);
  if (!inspected.document) throw new Error('Save: không đọc lại được bản DXF vừa ghi.');
  const next: DxfSource = { path: result.path, sha256: await sha256(actual), document: inspected.document, managed: true };
  assertCurrent();
  return next;
}

export async function exportDxfCopy(source: DxfSource | null, entities: CADEntity[], io = nativeDxfIO, assertCurrent = () => {}, layers=source?.document.layers): Promise<DxfCopy> {
  const captured = structuredClone(entities), capturedLayers: LayerDocument | undefined = layers?structuredClone(layers):undefined;
  const content = writeDxfCopy(source?.document ?? null, captured, capturedLayers);
  verifyDxfCopy(captured, content, capturedLayers); assertCurrent();
  if (source) await checkSource(source, io);
  assertCurrent();
  const result = await io.create(crypto.randomUUID(), content);
  const normalized = (path: string) => path.replace(/\\/g, '/').toLowerCase();
  if (!result.path || (source && normalized(result.path) === normalized(source.path)) || result.content !== content) throw new Error('Export copy: path/readback không hợp lệ. Bản vẽ được giữ lại.');
  const actual = await io.read(result.path);
  if (actual !== content) throw new Error('Export copy: nội dung trên đĩa khác nội dung đã ghi.');
  verifyDxfCopy(captured, actual, capturedLayers);
  if (source) await checkSource(source, io);
  const digest = await sha256(actual); assertCurrent();
  return { path: result.path, content: actual, sha256: digest };
}
