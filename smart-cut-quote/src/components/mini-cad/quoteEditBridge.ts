import { calculateSignedArea } from '@smart-cut/core/lib/dxf-converter/geometryUtils';
import { useQuoteStore } from '../../stores/quoteStore';
import type { CADEntity } from '../../lib/dxf-editor/types';
import type { DxfFile } from '../../types/quote';
import {
  analyzeDxfContentForParts,
  calculatePolygonPerimeter,
  type SplitPartResult,
} from '../../services/dxfPartSplitterService';
import { documentFingerprint, type CadOrigin } from './quoteBridge';
import { assertQuoteTarget, quoteEditGroup, sourcePathOf, pathKey, type QuoteEditTarget } from './quoteEditTarget';
import { analyzeLoadedParts, type ScratchPart } from './partDocument';
import { inspectDxf, writeDxfCopy } from './dxfDocument';
import { exportDxfCopy, nativeDxfIO, sha256, type DxfIO, type DxfSource } from './dxfFileSession';
import type { LayerDocument } from './layerDocument';
import { asStoreCadEntity, type CadAuxDocument } from './cadEntities';
import { inspectForgivingDxf, writeForgivingDxf } from './forgivingDxfCodec';
import { auditContourRepair } from './contourRepair';

export interface ApplyRequest {
  mode?: 'strict' | 'forgiving';
  requestId: string;
  target: QuoteEditTarget;
  source: DxfSource;
  entities: CADEntity[];
  fingerprint: string;
  signature: string;
  parts: ScratchPart[];
  rowPartIndices: number[];
  forgivingContent?: string;
  forgivingDraftUpdates?: DxfFile[];
  partCountChanged?: boolean;
  verifiedSource?: DxfSource;
}

export function captureQuoteEdit(fileId: string, route: CadOrigin['route']): QuoteEditTarget {
  const state = useQuoteStore.getState();
  const files = structuredClone(quoteEditGroup(state.files, fileId));
  return {
    handoffId: crypto.randomUUID(),
    draftId: state.draftSessionId,
    route,
    fileId,
    sourcePath: sourcePathOf(files.find(f => f.id === fileId)!),
    files,
    signature: JSON.stringify(files),
  };
}

const membership = (ids: string[] = []) =>
  ids.map(id => id.replace(/^handle-/i, '').replace(/^dxf:/i, '').toUpperCase()).sort().join(',');

function rowMapping(target: QuoteEditTarget, parts: ScratchPart[]): number[] {
  if (target.files.length === 1 && !target.files[0].isFromMultiPart) {
    if (parts.length !== 1) throw new Error('Apply cần đúng 1 part; split/merge cần mapping riêng. Có thể Export copy.');
    return [0];
  }
  const indices = target.files.map(f => {
    const key = membership(f.originalEntityIds);
    const matches = parts.flatMap((p, i) => (key && membership(p.originalEntityIds) === key ? [i] : []));
    if (matches.length !== 1) throw new Error('Không chứng minh được mapping identity part theo handles; giữ báo giá, có thể Export copy.');
    return matches[0];
  });
  if (indices.length !== parts.length || new Set(indices).size !== parts.length) {
    throw new Error('Mapping thiếu/trùng part hoặc sibling của file.');
  }
  return indices;
}

export function createApplyRequest(target: QuoteEditTarget, source: DxfSource, entities: CADEntity[]): ApplyRequest {
  const state = useQuoteStore.getState();
  assertQuoteTarget(target, state.draftSessionId, state.files);
  if (pathKey(source.path) !== pathKey(target.sourcePath)) throw new Error('DXF đang mở không thuộc part đích.');
  if (target.files.length > 1 || target.files[0].isFromMultiPart) rowMapping(target, analyzeLoadedParts(source.document));
  const captured = structuredClone(entities);
  const fingerprint = documentFingerprint(captured);
  const doc = inspectDxf(writeDxfCopy(source.document, captured));
  if (!doc.document) throw new Error(doc.issues.join('; '));
  const parts = analyzeLoadedParts(doc.document);
  const rowPartIndices = rowMapping(target, parts);
  const snapshot = structuredClone(target);
  return {
    mode: 'strict',
    requestId: crypto.randomUUID(),
    target: snapshot,
    source,
    entities: captured,
    fingerprint,
    parts,
    rowPartIndices,
    signature: JSON.stringify({ target: snapshot, sourceHash: source.sha256, fingerprint }),
  };
}

function splitPartToScratchPart(part: SplitPartResult): ScratchPart {
  const extArea = Math.abs(calculateSignedArea(part.exteriorPolygon));
  const holesArea = part.holePolygons.reduce((sum, h) => sum + Math.abs(calculateSignedArea(h)), 0);
  const netArea = extArea - holesArea;
  const area = netArea > 1e-3 ? netArea : part.boundingBox.width * part.boundingBox.height;
  return {
    area,
    cutLength: part.estimatedCutLength,
    pierceCount: 1 + part.holeCount,
    holeDetails: part.holePolygons.map(h => ({
      perimeter: Math.round(calculatePolygonPerimeter(h) * 100) / 100,
    })),
    polygon: {
      exterior: part.exteriorPolygon,
      holes: part.holePolygons,
      internalLines: part.internalLines,
      boundingBox: part.boundingBox,
    },
    sourceContourIndices: part.sourceContourIndices,
    originalEntityIds: part.originalEntityIds,
  };
}

function bboxMatchCost(
  oldRow: DxfFile,
  newPart: SplitPartResult,
): number {
  const oldBb = oldRow.partPolygon?.boundingBox;
  if (!oldBb) return 1e9;
  const oldCx = (oldBb.minX + oldBb.maxX) / 2;
  const oldCy = (oldBb.minY + oldBb.maxY) / 2;
  const newCx = (newPart.boundingBox.minX + newPart.boundingBox.maxX) / 2;
  const newCy = (newPart.boundingBox.minY + newPart.boundingBox.maxY) / 2;
  return (
    Math.hypot(oldCx - newCx, oldCy - newCy) +
    0.5 * (Math.abs(oldBb.width - newPart.boundingBox.width) + Math.abs(oldBb.height - newPart.boundingBox.height))
  );
}

function mergeSheetMetalMeta(
  oldRow: DxfFile | undefined,
  newPart: SplitPartResult,
): DxfFile['sheetMetalMeta'] {
  if (newPart.sheetMetalMeta) {
    return {
      ...newPart.sheetMetalMeta,
      ...(oldRow?.sheetMetalMeta?.manualBendStrokesOverride !== undefined
        ? { manualBendStrokesOverride: oldRow.sheetMetalMeta.manualBendStrokesOverride }
        : {}),
    };
  }
  if (oldRow?.sheetMetalMeta?.manualBendStrokesOverride !== undefined) {
    return {
      ...oldRow.sheetMetalMeta,
      effectiveBendStrokes: 0,
      bendGroups: [],
      maxBendSpanMm: 0,
      manualBendStrokesOverride: oldRow.sheetMetalMeta.manualBendStrokesOverride,
    };
  }
  return undefined;
}

function buildUpdatedRowFromSplitPart(
  template: DxfFile,
  part: SplitPartResult,
  scratch: ScratchPart,
  arrayIndex: number,
  multiPartGroup: boolean,
  overrideIdentity?: { id: string; name: string; parentFileId?: string },
): DxfFile {
  const updated: DxfFile = {
    ...template,
    ...(overrideIdentity ? { id: overrideIdentity.id, name: overrideIdentity.name } : {}),
    status: 'ok',
    preview: undefined,
    hasOpenContours: false,
    editVersion: (template.editVersion || 0) + 1,
    partPolygon: scratch.polygon,
    originalEntityIds: scratch.originalEntityIds,
    sourceContourIndices: scratch.sourceContourIndices,
    detectionId: part.detectionId,
    metadata: {
      area: scratch.area,
      cutLength: scratch.cutLength,
      pierceCount: scratch.pierceCount,
      dimensions: {
        width: scratch.polygon.boundingBox.width,
        height: scratch.polygon.boundingBox.height,
      },
      holeDetails: scratch.holeDetails,
    },
    sheetMetalMeta: mergeSheetMetalMeta(template, part),
    unitFabricationCost: undefined,
    totalFabricationCost: undefined,
    smallHoleCount: undefined,
    smallHoleChargedCount: undefined,
    smallHoleSurcharge: undefined,
  };
  if (multiPartGroup) {
    updated.isFromMultiPart = true;
    updated.partIndex = arrayIndex;
    updated.parentFileId = overrideIdentity?.parentFileId ?? template.parentFileId ?? template.id;
  } else {
    updated.isFromMultiPart = false;
    updated.partIndex = undefined;
    updated.parentFileId = undefined;
    updated.originalFilePath = undefined;
  }
  return updated;
}

function matchForgivingParts(
  targetFiles: DxfFile[],
  splitParts: SplitPartResult[],
  scratchParts: ScratchPart[],
  baseFileName: string,
): { rowPartIndices: number[]; draftUpdates: DxfFile[]; partCountChanged: boolean } {
  const usedParts = new Set<number>();
  const rowToPart = new Map<number, number>();

  // Pass 1: exact normalized handle overlap
  const normalizedSet = (ids: string[] = []) =>
    new Set(ids.map(id => id.replace(/^handle-/i, '').replace(/^dxf:/i, '').toUpperCase()));
  for (let r = 0; r < targetFiles.length; r++) {
    const oldSet = normalizedSet(targetFiles[r].originalEntityIds);
    if (oldSet.size === 0) continue;
    let bestP = -1;
    let bestOverlap = 0;
    for (let p = 0; p < splitParts.length; p++) {
      if (usedParts.has(p)) continue;
      let overlap = 0;
      for (const h of normalizedSet(splitParts[p].originalEntityIds)) {
        if (oldSet.has(h)) overlap++;
      }
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        bestP = p;
      }
    }
    if (bestP >= 0) {
      usedParts.add(bestP);
      rowToPart.set(r, bestP);
    }
  }

  // Pass 2: greedy nearest bounding-box centroid + size match
  type Candidate = { r: number; p: number; cost: number };
  const candidates: Candidate[] = [];
  for (let r = 0; r < targetFiles.length; r++) {
    if (rowToPart.has(r)) continue;
    for (let p = 0; p < splitParts.length; p++) {
      if (usedParts.has(p)) continue;
      candidates.push({ r, p, cost: bboxMatchCost(targetFiles[r], splitParts[p]) });
    }
  }
  candidates.sort((a, b) => a.cost - b.cost);
  for (const c of candidates) {
    if (rowToPart.has(c.r) || usedParts.has(c.p)) continue;
    rowToPart.set(c.r, c.p);
    usedParts.add(c.p);
  }

  const sameCount = targetFiles.length === splitParts.length;
  const multiPartGroup = splitParts.length > 1;

  if (sameCount) {
    const rowPartIndices = targetFiles.map((_, r) => rowToPart.get(r)!);
    const draftUpdates = targetFiles.map((oldRow, r) => {
      const pIdx = rowPartIndices[r];
      return buildUpdatedRowFromSplitPart(oldRow, splitParts[pIdx], scratchParts[pIdx], pIdx, multiPartGroup);
    });
    return { rowPartIndices, draftUpdates, partCountChanged: false };
  }

  // Part count changed (e.g. 1 open-contour error row repaired into N parts, or part added/deleted)
  const partToOldRow = new Map<number, DxfFile>();
  for (const [r, p] of rowToPart.entries()) {
    partToOldRow.set(p, targetFiles[r]);
  }
  const anchor = targetFiles[0];
  const baseParentId = anchor.parentFileId || anchor.id.replace(/-part\d+$/, '');
  const baseStem = baseFileName.replace(/\.dxf$/i, '');

  const draftUpdates = splitParts.map((part, pIdx) => {
    const matchedOld = partToOldRow.get(pIdx);
    if (matchedOld) {
      const keepId = multiPartGroup
        ? matchedOld.isFromMultiPart
          ? matchedOld.id
          : `${baseParentId}-part${pIdx + 1}`
        : matchedOld.id;
      const keepName = multiPartGroup
        ? matchedOld.isFromMultiPart
          ? matchedOld.name
          : `${baseStem}_Part${pIdx + 1}.dxf`
        : matchedOld.name;
      return buildUpdatedRowFromSplitPart(matchedOld, part, scratchParts[pIdx], pIdx, multiPartGroup, {
        id: keepId,
        name: keepName,
        parentFileId: multiPartGroup ? baseParentId : undefined,
      });
    }
    const inheritedTemplate: DxfFile = {
      ...anchor,
      quantity: 1,
      editVersion: 0,
      operations: [...anchor.operations],
    };
    return buildUpdatedRowFromSplitPart(inheritedTemplate, part, scratchParts[pIdx], pIdx, multiPartGroup, {
      id: multiPartGroup ? `${baseParentId}-part${pIdx + 1}` : baseParentId,
      name: multiPartGroup ? `${baseStem}_Part${pIdx + 1}.dxf` : `${baseStem}.dxf`,
      parentFileId: multiPartGroup ? baseParentId : undefined,
    });
  });

  // Ensure unique IDs in case matchedOld collided with generated `-partN`
  const seenIds = new Set<string>();
  for (let i = 0; i < draftUpdates.length; i++) {
    let candidateId = draftUpdates[i].id;
    let suffix = 2;
    while (seenIds.has(candidateId)) {
      candidateId = `${baseParentId}-part${i + 1}-${suffix++}`;
    }
    draftUpdates[i].id = candidateId;
    seenIds.add(candidateId);
  }

  return {
    rowPartIndices: splitParts.map((_, i) => i),
    draftUpdates,
    partCountChanged: true,
  };
}

export async function createForgivingApplyRequest(
  target: QuoteEditTarget,
  source: DxfSource,
  entitiesMap: Map<string, CADEntity>,
  layers: LayerDocument,
  aux: CadAuxDocument,
): Promise<ApplyRequest> {
  const state = useQuoteStore.getState();
  assertQuoteTarget(target, state.draftSessionId, state.files);
  if (pathKey(source.path) !== pathKey(target.sourcePath)) {
    throw new Error('DXF đang mở không thuộc part đích.');
  }

  const captured = structuredClone([...entitiesMap.values()]);
  const fingerprint = documentFingerprint(captured);
  const content = writeForgivingDxf(entitiesMap, layers, aux, aux.dxfMeta);
  const verified = inspectForgivingDxf(content);
  if (!verified.ok || verified.framingError) {
    throw new Error('Không thể xuất Forgiving DXF hợp lệ để cập nhật báo giá.');
  }

  const baseFileName = target.sourcePath.split(/[/\\]/).pop() || target.files[0]?.name || 'drawing.dxf';
  const contourAudit = auditContourRepair(
    captured,
    { tolerance: 0.5 },
    undefined,
    aux.cncIntents,
    aux.blocks,
  );
  const openDefectCount = contourAudit.issues.filter(i => i.kind !== 'micro').length;
  if (openDefectCount > 0) {
    throw new Error(
      `Bản vẽ còn ${openDefectCount} lỗi biên hở (Open Contour/Gap). Hãy mở công cụ "Vá biên hở" (REPAIR) để kiểm tra và vá trước khi Apply vào báo giá.`,
    );
  }
  const analysis = await analyzeDxfContentForParts(content, baseFileName);
  if (analysis.hasOpenContours || analysis.partCount === 0 || analysis.parts.length === 0) {
    throw new Error(
      'Bản vẽ còn biên hở hoặc không tìm thấy biên cắt kín hợp lệ. Hãy mở công cụ "Vá biên hở" (REPAIR) để kiểm tra và vá trước khi Apply vào báo giá.',
    );
  }

  const scratchParts = analysis.parts.map(splitPartToScratchPart);
  const matched = matchForgivingParts(target.files, analysis.parts, scratchParts, baseFileName);
  const snapshot = structuredClone(target);
  const requestId = crypto.randomUUID();

  return {
    mode: 'forgiving',
    requestId,
    target: snapshot,
    source,
    entities: captured,
    fingerprint,
    parts: scratchParts,
    rowPartIndices: matched.rowPartIndices,
    forgivingContent: content,
    forgivingDraftUpdates: matched.draftUpdates,
    partCountChanged: matched.partCountChanged,
    signature: JSON.stringify({
      mode: 'forgiving',
      target: snapshot,
      sourceHash: source.sha256,
      fingerprint,
      partCount: scratchParts.length,
    }),
  };
}

export async function applyDrawingToQuote(
  request: ApplyRequest,
  io: DxfIO = nativeDxfIO,
  currentEntities?: () => CADEntity[],
  assertLive = () => {},
) {
  const check = () => {
    assertLive();
    const state = useQuoteStore.getState();
    if (state.draftSessionId !== request.target.draftId) throw new Error('Báo giá đích đã thay đổi.');
    if (currentEntities && documentFingerprint(currentEntities()) !== request.fingerprint) {
      throw new Error('Bản vẽ đã thay đổi; kiểm tra lại trước khi Apply.');
    }
  };
  check();
  const receipt = useQuoteStore.getState().cadReceipts.get(request.requestId);
  if (receipt) {
    if (receipt.signature !== request.signature) throw new Error('Apply request đã dùng cho nội dung khác.');
    return [...receipt.ids];
  }
  const checkTarget = () => {
    check();
    const state = useQuoteStore.getState();
    assertQuoteTarget(request.target, state.draftSessionId, state.files);
  };
  checkTarget();

  if (request.mode === 'forgiving') {
    const content = request.forgivingContent;
    if (!content || !request.forgivingDraftUpdates?.length) {
      throw new Error('Thiếu dữ liệu Forgiving DXF để Apply vào báo giá.');
    }
    const persisted = await io.create(request.requestId, content);
    checkTarget();
    if (!persisted.path || persisted.content !== content) {
      throw new Error('Working copy trả về không khớp nội dung đã xuất.');
    }
    const actual = await io.read(persisted.path);
    checkTarget();
    if (actual !== content) {
      throw new Error('Nội dung đọc lại trên đĩa khác working copy đã ghi.');
    }
    const reParsed = inspectForgivingDxf(actual);
    if (!reParsed.ok || reParsed.framingError) {
      throw new Error('Không đọc lại được Forgiving working copy.');
    }
    const byteSize = new TextEncoder().encode(actual).length;
    const multiPartGroup = request.forgivingDraftUpdates.length > 1;
    const updates: DxfFile[] = request.forgivingDraftUpdates.map(row => ({
      ...row,
      path: persisted.path,
      size: byteSize,
      ...(multiPartGroup || row.isFromMultiPart ? { originalFilePath: persisted.path } : {}),
    }));
    const store = useQuoteStore.getState();
    const ids = request.partCountChanged
      ? store.replaceCadPartGroup(request.target, request.requestId, request.signature, updates)
      : store.applyCadParts(request.target, request.requestId, request.signature, updates);
    const digest = await sha256(actual);
    request.verifiedSource = {
      path: persisted.path,
      sha256: digest,
      document: {
        content: actual,
        inventory: reParsed.inventory,
        entities: reParsed.entities.map(asStoreCadEntity),
        layerColor: reParsed.layerDoc?.layers.get('0')?.color ?? '#ffffff',
        records: [],
        entityStart: 0,
        entityEnd: 0,
        headerEnd: 0,
        maxHandle: 0x100,
        newline: actual.includes('\r\n') ? '\r\n' : '\n',
        layers: reParsed.layerDoc ?? undefined,
      },
      managed: false,
      forgiving: true,
    };
    return ids;
  }

  const copy = await exportDxfCopy(request.source, request.entities, io, checkTarget);
  checkTarget();
  const parsed = inspectDxf(copy.content);
  if (!parsed.document) throw new Error('Không đọc lại được working copy.');
  const parts = analyzeLoadedParts(parsed.document);
  const mapping = rowMapping(request.target, parts);
  const updates: DxfFile[] = request.target.files.map((old, i) => {
    const index = mapping[i];
    const part = parts[index];
    const updated: DxfFile = {
      ...old,
      path: copy.path,
      size: new TextEncoder().encode(copy.content).length,
      status: 'ok',
      preview: undefined,
      hasOpenContours: false,
      editVersion: (old.editVersion || 0) + 1,
      partPolygon: part.polygon,
      originalEntityIds: part.originalEntityIds,
      sourceContourIndices: part.sourceContourIndices,
      detectionId: index,
      metadata: {
        area: part.area,
        cutLength: part.cutLength,
        pierceCount: part.pierceCount,
        dimensions: { width: part.polygon.boundingBox.width, height: part.polygon.boundingBox.height },
        holeDetails: part.holeDetails,
      },
      unitFabricationCost: undefined,
      totalFabricationCost: undefined,
      smallHoleCount: undefined,
      smallHoleChargedCount: undefined,
      smallHoleSurcharge: undefined,
    };
    if (old.originalFilePath || old.isFromMultiPart) updated.originalFilePath = copy.path;
    if (old.isFromMultiPart) updated.partIndex = index;
    return updated;
  });
  checkTarget();
  const ids = useQuoteStore.getState().applyCadParts(request.target, request.requestId, request.signature, updates);
  request.verifiedSource = { path: copy.path, sha256: copy.sha256, document: parsed.document };
  return ids;
}
