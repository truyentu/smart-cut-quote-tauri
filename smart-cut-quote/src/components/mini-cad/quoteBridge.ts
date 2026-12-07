import { getAppPlatform } from '../../platform';
import type { CADEntity } from '../../lib/dxf-editor/types';
import { useQuoteStore } from '../../stores/quoteStore';
import type { DxfFile } from '../../types/quote';
import { preparePartDocument, verifyPartReadback, type ScratchPart } from './partDocument';

export interface CadOrigin { draftId: string; route: '/upload' | '/library' | '/nesting' }
export interface AddRequest { requestId: string; fingerprint: string; entities: CADEntity[]; content: string; parts: ScratchPart[]; origin: CadOrigin }
export type PersistCadCopy = (requestId: string, content: string) => Promise<{ path: string; content: string }>;
export const documentFingerprint = (entities: CADEntity[]) => JSON.stringify(entities);
export function createAddRequest(entities: CADEntity[], origin: CadOrigin): AddRequest {
  const captured = JSON.parse(JSON.stringify(entities)) as CADEntity[];
  const prepared = preparePartDocument(captured);
  return { requestId: crypto.randomUUID(), fingerprint: documentFingerprint(captured), entities: captured, ...prepared, origin: { ...origin } };
}
const persistCopy: PersistCadCopy = (requestId, content) => getAppPlatform().files.createCadPartCopy(requestId, content);

export async function addDrawingToQuote(request: AddRequest, persist: PersistCadCopy = persistCopy, currentEntities?: () => CADEntity[]): Promise<string[]> {
  const check = () => {
    if (useQuoteStore.getState().draftSessionId !== request.origin.draftId) throw new Error('Báo giá đích đã đổi; bản vẽ được giữ lại.');
    if (currentEntities && documentFingerprint(currentEntities()) !== request.fingerprint) throw new Error('Bản vẽ đã thay đổi; cần kiểm tra lại trước khi thêm.');
  };
  check();
  const receipt = useQuoteStore.getState().cadReceipts.get(request.requestId);
  if (receipt) return [...receipt.ids];
  const result = await persist(request.requestId, request.content);
  if (!result.path || result.content !== request.content) throw new Error('Nội dung đọc lại khác bản DXF đã ghi. Quote chưa thay đổi.');
  verifyPartReadback(request.entities, result.content); check();
  const baseName = `CAD-${request.requestId.slice(0, 8)}`;
  const files: DxfFile[] = request.parts.map((part, i) => ({
    id: `${request.requestId}:${i}`, name: request.parts.length > 1 ? `${baseName}-part${i + 1}.dxf` : `${baseName}.dxf`,
    path: result.path, size: new TextEncoder().encode(result.content).length,
    quantity: 1, operations: [], status: 'ok', selected: true, hasOpenContours: false,
    partPolygon: part.polygon,
    sourceContourIndices: part.sourceContourIndices, originalEntityIds: part.originalEntityIds, detectionId: i,
    metadata: { area: part.area, cutLength: part.cutLength, pierceCount: part.pierceCount, dimensions: { width: part.polygon.boundingBox.width, height: part.polygon.boundingBox.height }, holeDetails: part.holeDetails },
    ...(request.parts.length > 1 ? { originalFilePath: result.path, parentFileId: request.requestId, partIndex: i, isFromMultiPart: true } : {}),
  }));
  return useQuoteStore.getState().addCadParts(request.origin.draftId, request.requestId, files);
}
