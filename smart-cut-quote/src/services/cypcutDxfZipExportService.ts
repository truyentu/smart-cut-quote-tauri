/**
 * CypCut 6-Layer & Pure Layer-0 Single `.DXF` + Batch `.ZIP` Export Service (Milestone 4)
 *
 * - Builds standardized workshop DXF filenames:
 *     `<PartCode>_<PartName>_<Thickness>mm_<Material>_SL<Qty>[_VeTrai_L|_VePhai_R]_<CypCut|CleanCut>.dxf`
 * - Supports both:
 *     1. `cypcut_annotated`: AC1021 UTF-8 6-layer CypCut standard (`0` White Cut 100% closed,
 *        `BEND_UP` Yellow Dashed, `BEND_DOWN` Green Dashdot, `BEND_NOTE` Cyan,
 *        `COUNTERSINK_MARK` Magenta Dashed, `FORMING_MARK` Blue Dashed)
 *     2. `clean_cut_only`: AC1021 UTF-8 pure `Layer 0` cutting contours ONLY
 * - Enforces closed-loop commercial protection:
 *     - Web `Guest` / `PendingZalo`: opens `SaasAuthGate` (`reason: 'export_dxf'`), 0 downloads
 *     - Web `Trial`: verifies 3-STEP-files/day quota across all distinct `sourceStepSha256`s
 *       via `ensureStepQuotaAuthorized` / `ensureMultipleStepQuotasAuthorized` (blocks mid-session bypass)
 *     - Web `Paid Active` & Desktop `.EXE` (Tauri): unlimited `.dxf` / `.zip` export via `PlatformAdapter.dialogs`
 */

import type {
  DxfExportVariant,
  DxfFile,
  PartChirality,
  StepExtractedPartItem,
  StepUnfoldManifest,
} from '@smart-cut/core/types';
import { getAppPlatform, isWebPlatform } from '../platform';
import {
  CYPCUT_SPEC_LAYERS,
  buildDxfFromPartPolygon,
  normalizeRawDxfToVariant,
  verifyCypCutDxfStructure,
  type DxfStructureVerificationResult,
} from '../utils/cypcutDxfCodec';
import { buildZipArchive, type ZipInputEntry } from '../utils/zipArchive';
import {
  ensureMultipleStepQuotasAuthorized,
  ensureStepQuotaAuthorized,
  formatStandardizedPartDxfName,
} from './stepUnfoldService';
import { isWebGuestRestricted, openWebAuthModal } from './webGuestMode';

export {
  CYPCUT_SPEC_LAYERS,
  buildDxfFromPartPolygon,
  normalizeRawDxfToVariant,
  verifyCypCutDxfStructure,
  type DxfStructureVerificationResult,
};

export interface StandardizedPartNameInput {
  partCode?: string;
  partName: string;
  thicknessMm?: number;
  materialGroup?: string;
  materialGrade?: string;
  quantity?: number;
  chirality?: PartChirality;
  variant: DxfExportVariant;
}

export function buildStandardizedPartDxfFileName(input: StandardizedPartNameInput): string {
  return formatStandardizedPartDxfName(input);
}

export async function resolvePartDxfContentForVariant(
  file: DxfFile,
  variant: DxfExportVariant,
): Promise<string> {
  const filesApi = getAppPlatform().files;

  if (file.isFromMultiPart && file.partPolygon) {
    return buildDxfFromPartPolygon(file, variant);
  }

  if (file.sheetMetalMeta?.sourceFormat === 'step_3d') {
    if (variant === 'clean_cut_only') {
      const canUseCleanCutCache =
        (file.editVersion ?? 1) <= 1 && Boolean(file.sheetMetalMeta.cleanCutDxfPath);
      if (canUseCleanCutCache && file.sheetMetalMeta.cleanCutDxfPath) {
        try {
          const cleanRaw = await filesApi.readTextFile(file.sheetMetalMeta.cleanCutDxfPath);
          if (cleanRaw.trim().length > 0) {
            if (verifyCypCutDxfStructure(cleanRaw, 'clean_cut_only').valid) {
              return cleanRaw;
            }
            return normalizeRawDxfToVariant(cleanRaw, 'clean_cut_only', file);
          }
        } catch {
          // Fall through to strip annotated DXF
        }
      }
      const rawAnnot = await filesApi.readTextFile(file.path);
      return normalizeRawDxfToVariant(rawAnnot, 'clean_cut_only', file);
    }

    const rawAnnot = await filesApi.readTextFile(file.path);
    const check = verifyCypCutDxfStructure(rawAnnot, 'cypcut_annotated');
    if (check.valid) {
      return rawAnnot;
    }
    return normalizeRawDxfToVariant(rawAnnot, 'cypcut_annotated', file);
  }

  // 2D DXF file (uploaded, QuickPart, MiniCAD, Photo-to-CAD)
  try {
    const raw = await filesApi.readTextFile(file.path);
    return normalizeRawDxfToVariant(raw, variant, file);
  } catch {
    if (file.partPolygon) {
      return buildDxfFromPartPolygon(file, variant);
    }
    throw new Error(`Không thể đọc tệp DXF "${file.name}" để xuất.`);
  }
}

export interface SinglePartDxfExportResult {
  exported: boolean;
  blockedByGuest: boolean;
  savedPath: string | null;
}

export interface BatchDxfZipExportResult {
  exported: boolean;
  blockedByGuest: boolean;
  savedPath: string | null;
  fileCount: number;
  quotaAuthorizedSha256?: string | null;
}

/**
 * Exports a single `DxfFile` part from `PartLibrary` as a standardized `.DXF` file
 * honoring the selected CypCut 6-Layer / Pure Layer-0 mode, Guest/PendingZalo lock,
 * and mid-session Web Trial 3-STEP-files/day quota!
 */
export async function exportPartLibrarySingleDxfWithGuard(params: {
  file: DxfFile;
  variant: DxfExportVariant;
  partCode?: string;
}): Promise<SinglePartDxfExportResult> {
  if (isWebGuestRestricted()) {
    openWebAuthModal({ initialTab: 'register', reason: 'export_dxf' });
    return { exported: false, blockedByGuest: true, savedPath: null };
  }

  const { file, variant, partCode } = params;
  if (file.status === 'error' || file.hasOpenContours) {
    throw new Error(`Chi tiết "${file.name}" đang có lỗi biên dạng hở, vui lòng sửa trước khi xuất DXF.`);
  }

  if (isWebPlatform() && file.sheetMetalMeta?.sourceStepSha256) {
    await ensureStepQuotaAuthorized({
      fileSha256: file.sheetMetalMeta.sourceStepSha256,
    });
  }

  const content = await resolvePartDxfContentForVariant(file, variant);
  const thicknessMm =
    file.material?.thickness ??
    file.materialThickness ??
    file.sheetMetalMeta?.detectedThicknessMm ??
    0;
  const materialGroup = file.material?.name || file.materialGroup;
  const materialGrade = file.material?.grade || file.materialGrade;

  const defaultFileName = buildStandardizedPartDxfFileName({
    partCode,
    partName: file.name,
    thicknessMm,
    materialGroup,
    materialGrade,
    quantity: file.quantity || 1,
    chirality: file.sheetMetalMeta?.mirrorPartnerFileId
      ? (file.sheetMetalMeta.chirality ?? 'symmetric')
      : 'symmetric',
    variant,
  });

  const savedPath = await getAppPlatform().dialogs.saveTextOutput({
    defaultFileName,
    content,
    mimeType: 'application/dxf;charset=utf-8',
    filters: [{ name: 'DXF Files', extensions: ['dxf'] }],
  });

  return {
    exported: Boolean(savedPath),
    blockedByGuest: false,
    savedPath,
  };
}

/**
 * Exports all checked unfoldable STEP parts from `StepAssemblyInspectorModal` as a single `.ZIP` archive.
 */
export async function exportStepAssemblyZipWithGuard(params: {
  manifest: StepUnfoldManifest;
  selectedPartQuantities: ReadonlyMap<string, number>;
  variant: DxfExportVariant;
  materialGroup?: string;
  materialGrade?: string;
  quotaContext?: {
    stepFilePath?: string | null;
    fileSha256?: string | null;
    alreadyAuthorizedSha256?: string | null;
  };
}): Promise<BatchDxfZipExportResult> {
  if (isWebGuestRestricted()) {
    openWebAuthModal({ initialTab: 'register', reason: 'export_dxf' });
    return { exported: false, blockedByGuest: true, savedPath: null, fileCount: 0 };
  }

  let quotaAuthorizedSha256 = params.quotaContext?.alreadyAuthorizedSha256 ?? null;
  if (
    isWebPlatform() &&
    params.quotaContext &&
    (params.quotaContext.stepFilePath || params.quotaContext.fileSha256)
  ) {
    const authRes = await ensureStepQuotaAuthorized(params.quotaContext);
    quotaAuthorizedSha256 = authRes.quotaAuthorizedSha256;
  }

  const eligibleParts: StepExtractedPartItem[] = params.manifest.uniqueParts.filter(
    (p) =>
      (p.classification === 'flat_sheet' || p.classification === 'folded_sheet') &&
      p.unfoldSuccess &&
      (params.selectedPartQuantities.get(p.partId) ?? 0) >= 1,
  );

  if (eligibleParts.length === 0) {
    throw new Error('Vui lòng tích chọn ít nhất 1 chi tiết kim loại tấm hợp lệ để xuất gói ZIP.');
  }

  const filesApi = getAppPlatform().files;
  const zipEntries: ZipInputEntry[] = [];

  for (let idx = 0; idx < eligibleParts.length; idx++) {
    const part = eligibleParts[idx];
    const qty = Math.max(1, Math.round(params.selectedPartQuantities.get(part.partId) || part.bomQuantity || 1));
    const targetPath =
      params.variant === 'clean_cut_only'
        ? part.cleanCutDxfPath || part.annotatedDxfPath
        : part.annotatedDxfPath || part.cleanCutDxfPath;
    if (!targetPath) continue;

    let dxfContent = await filesApi.readTextFile(targetPath);
    if (!verifyCypCutDxfStructure(dxfContent, params.variant).valid) {
      dxfContent = normalizeRawDxfToVariant(dxfContent, params.variant);
    }

    const entryName = buildStandardizedPartDxfFileName({
      partCode: `P${idx + 1}`,
      partName: part.partName || part.partId,
      thicknessMm: part.meta.detectedThicknessMm,
      materialGroup: params.materialGroup,
      materialGrade: params.materialGrade,
      quantity: qty,
      chirality: part.meta.mirrorPartnerFileId ? part.meta.chirality : 'symmetric',
      variant: params.variant,
    });

    zipEntries.push({ fileName: entryName, content: dxfContent });
  }

  if (zipEntries.length === 0) {
    throw new Error('Không tìm thấy bản vẽ trải phẳng .DXF nào để đóng gói ZIP.');
  }

  const zipBytes = await buildZipArchive(zipEntries);
  const srcStem =
    (params.manifest.sourceFileName || 'Assembly')
      .replace(/\.(step|stp)$/i, '')
      .replace(/[^a-zA-Z0-9._\-\u00C0-\u024F\u1E00-\u1EFF]/g, '_')
      .slice(0, 60) || 'STEP_Parts';
  const modeTag = params.variant === 'clean_cut_only' ? 'CleanCut' : 'CypCut';

  const savedPath = await getAppPlatform().dialogs.saveBinaryOutput({
    defaultFileName: `${srcStem}_${modeTag}_${zipEntries.length}Parts.zip`,
    data: zipBytes,
    mimeType: 'application/zip',
    filters: [{ name: 'ZIP Archive', extensions: ['zip'] }],
    title: 'Lưu gói ZIP các bản vẽ trải phẳng .DXF',
  });

  return {
    exported: Boolean(savedPath),
    blockedByGuest: false,
    savedPath,
    fileCount: zipEntries.length,
    ...(quotaAuthorizedSha256 ? { quotaAuthorizedSha256 } : {}),
  };
}

/**
 * Exports selected `DxfFile` parts in `PartLibrary` as a single `.ZIP` archive.
 * Enforces Guest/PendingZalo lock AND mid-session Trial 3-STEP-files/day quota across all STEP sources!
 */
export async function exportPartLibraryDxfZipWithGuard(params: {
  files: readonly DxfFile[];
  variant: DxfExportVariant;
  quoteNumber?: string | null;
}): Promise<BatchDxfZipExportResult> {
  if (isWebGuestRestricted()) {
    openWebAuthModal({ initialTab: 'register', reason: 'export_dxf' });
    return { exported: false, blockedByGuest: true, savedPath: null, fileCount: 0 };
  }

  const activeFiles = params.files.filter(
    (f) => f.selected !== false && f.status !== 'error' && !f.hasOpenContours,
  );
  if (activeFiles.length === 0) {
    throw new Error('Vui lòng chọn ít nhất 1 chi tiết hợp lệ để xuất gói ZIP file .DXF.');
  }

  if (isWebPlatform()) {
    const stepShas = activeFiles.map((f) => f.sheetMetalMeta?.sourceStepSha256);
    await ensureMultipleStepQuotasAuthorized(stepShas);
  }

  const zipEntries: ZipInputEntry[] = [];
  for (let idx = 0; idx < activeFiles.length; idx++) {
    const file = activeFiles[idx];
    const dxfContent = await resolvePartDxfContentForVariant(file, params.variant);
    const thicknessMm =
      file.material?.thickness ??
      file.materialThickness ??
      file.sheetMetalMeta?.detectedThicknessMm ??
      0;
    const materialGroup = file.material?.name || file.materialGroup;
    const materialGrade = file.material?.grade || file.materialGrade;

    const entryName = buildStandardizedPartDxfFileName({
      partCode: `P${idx + 1}`,
      partName: file.name,
      thicknessMm,
      materialGroup,
      materialGrade,
      quantity: file.quantity || 1,
      chirality: file.sheetMetalMeta?.mirrorPartnerFileId
        ? (file.sheetMetalMeta.chirality ?? 'symmetric')
        : 'symmetric',
      variant: params.variant,
    });

    zipEntries.push({ fileName: entryName, content: dxfContent });
  }

  const zipBytes = await buildZipArchive(zipEntries);
  const modeTag = params.variant === 'clean_cut_only' ? 'CleanCut' : 'CypCut';
  const dateTag = new Date().toISOString().split('T')[0];
  const prefix = params.quoteNumber
    ? `DXF_${params.quoteNumber.replace(/[^a-zA-Z0-9._-]/g, '_')}`
    : `DXF_PhoiPhang_${dateTag}`;

  const savedPath = await getAppPlatform().dialogs.saveBinaryOutput({
    defaultFileName: `${prefix}_${modeTag}_${zipEntries.length}Parts.zip`,
    data: zipBytes,
    mimeType: 'application/zip',
    filters: [{ name: 'ZIP Archive', extensions: ['zip'] }],
    title: 'Lưu gói ZIP các bản vẽ .DXF chuẩn CypCut',
  });

  return {
    exported: Boolean(savedPath),
    blockedByGuest: false,
    savedPath,
    fileCount: zipEntries.length,
  };
}
