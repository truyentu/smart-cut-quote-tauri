/**
 * Photo-to-2D-CAD -> SmartCut Quote Store Bridge
 *
 * Enforces the Scale Safety Gate (calibrated-aruco / calibrated-manual only),
 * serializes a cut-only Layer `0` metric DXF (`includeDimensions: false`),
 * persists through `create_cad_part_copy`, splits/analyzes through SmartCut's
 * standard DXF pipeline (`analyzeDxfContentForParts` + `createDxfFilesFromParts`),
 * and commits atomically into `useQuoteStore`.
 */

import { getAppPlatform } from '../../../platform';
import { calculateSignedArea } from '@smart-cut/core/lib/dxf-converter/geometryUtils';
import type { PersistCadCopy } from '../../../components/mini-cad/quoteBridge';
import {
  analyzeDxfContentForParts,
  createDxfFilesFromParts,
} from '../../../services/dxfPartSplitterService';
import { useQuoteStore } from '../../../stores/quoteStore';
import type { DxfFile } from '../../../types/quote';
import { writeCadDxf } from '../core/dxfWriter';
import type { TracePipelineOutput, TraceReport } from '../core/types';

export interface AddPhotoToQuoteOptions {
  output: TracePipelineOutput;
  partName: string;
  quantity?: number;
  persistCopy?: PersistCadCopy;
}

const defaultPersistCopy: PersistCadCopy = (requestId, content) =>
  getAppPlatform().files.createCadPartCopy(requestId, content);

/**
 * Scale Safety Gate:
 * Only calibrated results (ArUco board or manual caliper input) are allowed
 * to enter Quote pricing. Uncalibrated estimates must be calibrated first or
 * opened in MiniCAD for manual scaling.
 */
export function canAddPhotoToQuote(scaleStatus: TraceReport['scaleStatus']): boolean {
  return scaleStatus === 'calibrated-aruco' || scaleStatus === 'calibrated-manual';
}

function sanitizePartStem(rawName: string): string {
  const leaf = rawName.trim().split(/[\\/]/).pop() ?? '';
  const withoutExt = leaf.replace(/\.(jpg|jpeg|png|webp|heic|heif|dxf|dwg)$/i, '');
  const cleaned = withoutExt.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return cleaned || 'photo-part';
}

export async function addPhotoItemToQuote(
  opts: AddPhotoToQuoteOptions
): Promise<{ addedIds: string[]; path: string }> {
  const { output, partName, quantity = 1, persistCopy = defaultPersistCopy } = opts;

  // 1. Scale Safety Gate (fail closed before any IPC or store mutation)
  if (!canAddPhotoToQuote(output.report.scaleStatus)) {
    throw new Error(
      'Chưa có tỷ lệ thực tế — hãy nhập 1 kích thước thước kẹp (Rộng/Cao) hoặc chụp cùng bảng ArUco trước khi thêm vào báo giá.'
    );
  }

  const hasCutGeometry = output.primitives.some((p) => p.layer === '0');
  if (!hasCutGeometry) {
    throw new Error('Không tìm thấy biên dạng cắt khép kín trên Layer 0 để thêm vào báo giá.');
  }

  const expectedDraftId = useQuoteStore.getState().draftSessionId;
  const cleanStem = sanitizePartStem(partName);
  const displayName = `${cleanStem}.dxf`;
  const safeQuantity = Math.max(1, Math.round(Number.isFinite(quantity) ? quantity : 1));

  // 2. Emit pure cut-only Layer 0 DXF (zero DIM entities so contour analysis never flags open dims)
  const dxfContent = writeCadDxf(output.primitives, output.report, {
    includeDimensions: false,
    autoLevelDxf: true,
    partName: cleanStem,
  });

  // 3. Persist managed DXF copy via Tauri command (or test override) and verify readback
  const requestId = crypto.randomUUID();
  const saved = await persistCopy(requestId, dxfContent);
  if (!saved.path || saved.content !== dxfContent) {
    throw new Error('Nội dung DXF đọc lại khác bản đã ghi. Báo giá chưa thay đổi.');
  }

  if (useQuoteStore.getState().draftSessionId !== expectedDraftId) {
    throw new Error('Báo giá đích đã đổi; chi tiết từ ảnh chưa được thêm.');
  }

  // 4. Analyze DXF content with SmartCut's standard contour/part splitter pipeline
  const analysis = await analyzeDxfContentForParts(saved.content, displayName);
  analysis.originalFilePath = saved.path;
  analysis.originalFileName = displayName;

  if (analysis.hasOpenContours || analysis.partCount === 0 || analysis.parts.length === 0) {
    throw new Error(
      'Không xác minh được biên dạng cắt khép kín từ ảnh chụp. Hãy kiểm tra trong MiniCAD trước khi báo giá.'
    );
  }

  const byteSize = new TextEncoder().encode(saved.content).length;
  const rawFiles = createDxfFilesFromParts(analysis, requestId);

  const enrichedFiles: DxfFile[] = rawFiles.map((file, idx) => {
    const splitPart = analysis.parts[idx];
    const isSingle = rawFiles.length === 1;
    const partNameResolved = isSingle ? displayName : `${cleanStem}_Part${idx + 1}.dxf`;

    let area = file.metadata?.area ?? 0;
    if (splitPart) {
      const extArea = Math.abs(calculateSignedArea(splitPart.exteriorPolygon));
      const holesArea = splitPart.holePolygons.reduce(
        (sum, h) => sum + Math.abs(calculateSignedArea(h)),
        0
      );
      const netPolyArea = extArea - holesArea;
      if (isSingle && Number.isFinite(output.report.areaMm2) && output.report.areaMm2 > 0) {
        area = output.report.areaMm2;
      } else if (netPolyArea > 1e-3) {
        area = netPolyArea;
      } else {
        area = splitPart.boundingBox.width * splitPart.boundingBox.height;
      }
    }

    return {
      ...file,
      id: isSingle ? requestId : `${requestId}:${idx}`,
      name: partNameResolved,
      path: saved.path,
      size: byteSize,
      quantity: safeQuantity,
      status: 'ok',
      selected: true,
      hasOpenContours: false,
      ...(splitPart
        ? {
            detectionId: splitPart.detectionId,
            sourceContourIndices: splitPart.sourceContourIndices,
            originalEntityIds: splitPart.originalEntityIds,
            partPolygon: {
              exterior: splitPart.exteriorPolygon,
              holes: splitPart.holePolygons,
              internalLines: splitPart.internalLines,
              boundingBox: splitPart.boundingBox,
            },
            metadata: {
              cutLength: file.metadata?.cutLength ?? splitPart.estimatedCutLength,
              pierceCount: 1 + splitPart.holeCount,
              area,
              dimensions: {
                width: splitPart.boundingBox.width,
                height: splitPart.boundingBox.height,
              },
              holeDetails: file.metadata?.holeDetails,
            },
          }
        : {}),
    };
  });

  // 5. Atomic commit to QuoteStore (invalidates stale nesting/summary caches via addCadParts)
  const store = useQuoteStore.getState();
  const addedIds = store.addCadParts(expectedDraftId, requestId, enrichedFiles);
  store.addDxfAnalysisResults(new Map([[saved.path, analysis]]));

  return { addedIds, path: saved.path };
}
