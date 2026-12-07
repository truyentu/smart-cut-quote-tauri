/**
 * Cross-Platform 3D STEP Sheet-Metal Unfolding & Commercial Guard Service
 *
 * Delegates to `getAppPlatform().compute`:
 * - Desktop Tauri: LGPL-clean sidecar CLI (`binaries/smartcut-step-unfold.exe`, <= 250 MB)
 * - Web SaaS: Lazy-loaded OCCT + Clipper2 WebAssembly worker (`smart_cut_step_wasm.wasm`)
 *   - Guest / PendingZalo: <= 15 MB preview allowed, 0 DOM price leaks, ALL .DXF exports locked
 *   - Trial: <= 80 MB, 3 distinct STEP files/day (idempotent by SHA-256 via `step:<sha256>`)
 *   - Paid Active: <= 80 MB Web safety ceiling, unlimited imports & exports
 */

import { DEFAULT_SHOP_BEND_RULES } from '@smart-cut/core/services/bendCompensationService';
import type {
  DxfExportVariant,
  DxfFile,
  PartChirality,
  SheetMetalPartMeta,
  StepExtractedPartItem,
  StepUnfoldManifest,
  StepUnfoldRequest,
} from '@smart-cut/core/types';
import { getAppPlatform, isWebPlatform } from '../platform';
import { sha256Hex } from '../platform/web/gzipUtils';
import { loadStoredSaasSession, subscribeSaasSession } from '../platform/web/saasApiClient';
import { MAX_WEB_STEP_BYTES } from '../platform/web/WebComputeService';
import type { MaterialStock } from './database/types';
import {
  analyzeDxfForParts,
  calculatePolygonPerimeter,
  type DxfAnalysisResult,
} from './dxfPartSplitterService';
import { isWebGuestRestricted, openWebAuthModal } from './webGuestMode';
import {
  TrialDailyLimitError,
  consumeWebTrialAction,
  type TrialLimitReachedInfo,
} from './webTrialUsageService';
import { buildDxfMaterialFieldsFromStock } from '../utils/materialSelectionMode';
import {
  normalizeRawDxfToVariant,
  verifyCypCutDxfStructure,
} from '../utils/cypcutDxfCodec';

export { MAX_WEB_STEP_BYTES };

const authorizedStepShasByUserScope = new Set<string>();

subscribeSaasSession((session) => {
  if (!session) {
    authorizedStepShasByUserScope.clear();
  }
});

function resolveCurrentSaasUserScope(): string {
  const session = loadStoredSaasSession();
  const tok = session?.accessToken || 'no_tok';
  const uid = session?.me?.user?.id || session?.me?.license?.key || 'anon';
  const status = session?.me?.license?.status || 'Unknown';
  const dateVn = session?.me?.daily_usage?.date_vn || '';
  return `${tok}:${uid}:${status}:${dateVn}`;
}

export function resetAuthorizedStepShaCacheForTests(): void {
  authorizedStepShasByUserScope.clear();
}

export function formatStandardizedPartDxfName(params: {
  partCode?: string;
  partName: string;
  thicknessMm?: number;
  materialGroup?: string;
  materialGrade?: string;
  quantity?: number;
  chirality?: PartChirality;
  variant: DxfExportVariant;
}): string {
  const safeToken = (raw: string): string =>
    raw
      .trim()
      .replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_')
      .replace(/\s+/g, '')
      .replace(/[^a-zA-Z0-9._\-\u00C0-\u024F\u1E00-\u1EFF]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '');

  const strippedBase = params.partName
    .replace(/\.(dxf|step|stp)$/i, '')
    .replace(/(?:_VeTrai_L|_VePhai_R|_CypCut|_CleanCut|_cypcut|_clean)+$/gi, '')
    .trim();

  let baseToken = safeToken(strippedBase) || 'Part';
  if (baseToken.length > 56) {
    baseToken = baseToken.slice(0, 56).replace(/_+$/g, '');
  }

  const tokens: string[] = [];
  if (params.partCode) {
    const codeTok = safeToken(params.partCode);
    if (codeTok && !baseToken.toUpperCase().startsWith(`${codeTok.toUpperCase()}_`)) {
      tokens.push(codeTok);
    }
  }
  tokens.push(baseToken);

  if (typeof params.thicknessMm === 'number' && Number.isFinite(params.thicknessMm) && params.thicknessMm > 0) {
    const roundedT = Math.round(params.thicknessMm * 100) / 100;
    const tStr = Math.abs(roundedT - Math.round(roundedT)) < 0.01 ? String(Math.round(roundedT)) : String(roundedT);
    tokens.push(`${tStr}mm`);
  }

  const grpTok = params.materialGroup ? safeToken(params.materialGroup) : '';
  const grdTok = params.materialGrade ? safeToken(params.materialGrade) : '';
  if (grpTok) {
    tokens.push(grpTok);
  }
  if (grdTok && (!grpTok || !grpTok.toLowerCase().includes(grdTok.toLowerCase()))) {
    tokens.push(grdTok);
  }

  if (typeof params.quantity === 'number' && Number.isFinite(params.quantity) && params.quantity >= 1) {
    tokens.push(`SL${Math.max(1, Math.round(params.quantity))}`);
  }

  if (params.chirality === 'left') {
    tokens.push('VeTrai_L');
  } else if (params.chirality === 'right') {
    tokens.push('VePhai_R');
  }

  tokens.push(params.variant === 'clean_cut_only' ? 'CleanCut' : 'CypCut');
  return `${tokens.join('_')}.dxf`;
}

/**
 * Maximum allowed STEP input size in Web Guest / PendingZalo preview mode (15 MB per Spec Decision #3).
 */
export const MAX_GUEST_STEP_BYTES = 15 * 1024 * 1024;

export type StepCommercialGuardCode =
  | 'EMPTY_FILE'
  | 'GUEST_SIZE_LIMIT'
  | 'WEB_SIZE_LIMIT'
  | 'INVALID_ISO_STEP'
  | 'TRIAL_DAILY_LIMIT'
  | 'MOBILE_UNSUPPORTED';

export class StepCommercialGuardError extends Error {
  constructor(
    public readonly code: StepCommercialGuardCode,
    message: string,
    public readonly limitInfo?: TrialLimitReachedInfo,
  ) {
    super(message);
    this.name = 'StepCommercialGuardError';
  }
}

export function isStepModelFileName(pathOrName: string): boolean {
  return /\.(step|stp)$/i.test(pathOrName.trim());
}

export async function isStepUnfoldAvailable(): Promise<boolean> {
  try {
    return await getAppPlatform().compute.isStepUnfoldAvailable();
  } catch {
    return false;
  }
}

export function hasValidStepIsoHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength === 0) return false;
  const probeLen = Math.min(4096, bytes.byteLength);
  const headText = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, probeLen));
  return headText.includes('ISO-10303-21');
}

export function resolveMaterialPhysicsForStep(
  materialGroup?: string,
  matchedStock?: MaterialStock | null,
): { densityKgPerDm3: number; utsMpa: number; defaultKFactor: number } {
  const lower = (materialGroup || '').toLowerCase();
  let densityKgPerDm3 = 7.85;
  let utsMpa = 420;
  let defaultKFactor = 0.38;

  if (lower.includes('stainless') || lower.includes('inox') || lower.includes('sus')) {
    densityKgPerDm3 = 7.93;
    utsMpa = 620;
    defaultKFactor = 0.42;
  } else if (lower.includes('alum') || lower.includes('nhôm') || lower.includes('nhom')) {
    densityKgPerDm3 = 2.7;
    utsMpa = 230;
    defaultKFactor = 0.35;
  } else if (lower.includes('copper') || lower.includes('đồng') || lower.includes('dong')) {
    densityKgPerDm3 = 8.96;
    utsMpa = 260;
    defaultKFactor = 0.38;
  }

  if (matchedStock && Number.isFinite(matchedStock.density) && matchedStock.density > 0) {
    densityKgPerDm3 =
      matchedStock.density > 100
        ? Math.round((matchedStock.density / 1000) * 1000) / 1000
        : matchedStock.density;
  }

  return { densityKgPerDm3, utsMpa, defaultKFactor };
}

/**
 * Validates STEP raw bytes BEFORE VFS ingestion or Trial quota deduction.
 */
export async function preflightWebStepRawBytes(
  rawBytes: Uint8Array,
  fileName: string = 'assembly.step',
): Promise<void> {
  if (rawBytes.byteLength === 0) {
    throw new StepCommercialGuardError(
      'EMPTY_FILE',
      `Tệp "${fileName}" rỗng (0 bytes).`,
    );
  }

  if (isWebPlatform()) {
    if (isWebGuestRestricted() && rawBytes.byteLength > MAX_GUEST_STEP_BYTES) {
      const sizeMb = (rawBytes.byteLength / (1024 * 1024)).toFixed(1);
      openWebAuthModal({ initialTab: 'register', reason: 'step_guest_limit' });
      throw new StepCommercialGuardError(
        'GUEST_SIZE_LIMIT',
        `Tệp STEP (${sizeMb} MB) vượt giới hạn 15 MB của chế độ xem thử nhanh. Vui lòng đăng ký qua SĐT Zalo (Miễn phí trải nghiệm sớm - Đầy đủ tính năng) để mở cụm lắp ghép tới 80 MB!`,
      );
    }

    if (rawBytes.byteLength > MAX_WEB_STEP_BYTES) {
      const sizeMb = (rawBytes.byteLength / (1024 * 1024)).toFixed(1);
      throw new StepCommercialGuardError(
        'WEB_SIZE_LIMIT',
        `Tệp STEP (${sizeMb} MB) vượt quá giới hạn an toàn 80 MB trên trình duyệt Web. Vui lòng mở bằng bản cài đặt SmartCut Desktop (.EXE) để xử lý lắp ghép lớn tới 250 MB.`,
      );
    }
  }

  if (!hasValidStepIsoHeader(rawBytes)) {
    throw new StepCommercialGuardError(
      'INVALID_ISO_STEP',
      `Tệp "${fileName}" không có chữ ký chuẩn STEP ISO-10303-21 hợp lệ.`,
    );
  }
}

/**
 * Validates a browser `File` object BEFORE allocating a full-file `ArrayBuffer` or touching IndexedDB VFS,
 * then stages valid `.step`/`.stp` bytes silently into `vfs://temp-step/<sha256>/<name>` so raw 3D models
 * never trigger CloudSync uploads or hit the 50 MB R2/D1 per-file ceiling.
 */
export async function preflightAndStageWebStepBrowserFile(file: File): Promise<string> {
  const fileName = file.name || 'assembly.step';
  if (file.size === 0) {
    throw new StepCommercialGuardError('EMPTY_FILE', `Tệp "${fileName}" rỗng (0 bytes).`);
  }

  if (isWebPlatform()) {
    if (isWebGuestRestricted() && file.size > MAX_GUEST_STEP_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      openWebAuthModal({ initialTab: 'register', reason: 'step_guest_limit' });
      throw new StepCommercialGuardError(
        'GUEST_SIZE_LIMIT',
        `Tệp STEP (${sizeMb} MB) vượt giới hạn 15 MB của chế độ xem thử nhanh. Vui lòng đăng ký qua SĐT Zalo (Miễn phí trải nghiệm sớm - Đầy đủ tính năng) để mở cụm lắp ghép tới 80 MB!`,
      );
    }

    if (file.size > MAX_WEB_STEP_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      throw new StepCommercialGuardError(
        'WEB_SIZE_LIMIT',
        `Tệp STEP (${sizeMb} MB) vượt quá giới hạn an toàn 80 MB trên trình duyệt Web. Vui lòng mở bằng bản cài đặt SmartCut Desktop (.EXE) để xử lý lắp ghép lớn tới 250 MB.`,
      );
    }
  }

  const headSlice = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  if (!hasValidStepIsoHeader(headSlice)) {
    throw new StepCommercialGuardError(
      'INVALID_ISO_STEP',
      `Tệp "${fileName}" không có chữ ký chuẩn STEP ISO-10303-21 hợp lệ.`,
    );
  }

  const fullBytes = new Uint8Array(await file.arrayBuffer());
  const filesApi = getAppPlatform().files;
  if (isWebPlatform() && typeof filesApi.putSilentEntry === 'function') {
    const hash = await sha256Hex(fullBytes);
    const safeName = (fileName.split(/[/\\]/).pop() || 'assembly.step').replace(/[^a-zA-Z0-9._-]/g, '_');
    const vfsPath = `vfs://temp-step/${hash}/${safeName}`;
    await filesApi.putSilentEntry(vfsPath, fullBytes);
    return vfsPath;
  }

  return filesApi.ingestBinaryFile(fileName, fullBytes);
}

/**
 * Ensures the current authenticated Web session (`Trial` / `Active`) has authorized/consumed
 * a `step_import` quota slot for `fileSha256`.
 * - In `Guest` / `PendingZalo` preview mode, returns `quotaAuthorizedSha256: null` so if the user
 *   later signs into a `Trial` account while the Inspector Modal is still open, `.DXF` export,
 *   live re-unfold, and Quote insertion STILL enforce the 3-files/day Trial cap!
 */
export async function ensureStepQuotaAuthorized(params: {
  stepFilePath?: string | null;
  fileSha256?: string | null;
  alreadyAuthorizedSha256?: string | null;
}): Promise<{ fileSha256: string | null; quotaAuthorizedSha256: string | null }> {
  if (!isWebPlatform()) {
    return { fileSha256: null, quotaAuthorizedSha256: null };
  }

  let sha = params.fileSha256?.trim() || null;
  if (!sha && params.stepFilePath) {
    const stepBytes = await getAppPlatform().files.readBinaryFile(params.stepFilePath);
    sha = await sha256Hex(stepBytes);
  }

  if (isWebGuestRestricted() || !sha) {
    return { fileSha256: sha, quotaAuthorizedSha256: null };
  }

  const scopeKey = `${resolveCurrentSaasUserScope()}:${sha}`;
  if (
    params.alreadyAuthorizedSha256 === sha ||
    (params.alreadyAuthorizedSha256 === undefined && authorizedStepShasByUserScope.has(scopeKey))
  ) {
    authorizedStepShasByUserScope.add(scopeKey);
    return { fileSha256: sha, quotaAuthorizedSha256: sha };
  }

  const quota = await consumeWebTrialAction('step_import', `step:${sha}`);
  if (!quota.allowed) {
    const limitErr = new TrialDailyLimitError(quota.limitInfo);
    throw new StepCommercialGuardError('TRIAL_DAILY_LIMIT', limitErr.message, quota.limitInfo);
  }

  authorizedStepShasByUserScope.add(scopeKey);
  return { fileSha256: sha, quotaAuthorizedSha256: sha };
}

export async function ensureMultipleStepQuotasAuthorized(
  stepShas: Iterable<string | null | undefined>,
): Promise<void> {
  if (!isWebPlatform() || isWebGuestRestricted()) {
    return;
  }
  const uniqueShas = Array.from(
    new Set(
      Array.from(stepShas)
        .map((s) => s?.trim())
        .filter((s): s is string => Boolean(s)),
    ),
  );
  for (const sha of uniqueShas) {
    await ensureStepQuotaAuthorized({ fileSha256: sha });
  }
}

export interface UnfoldStepPathOptions {
  displayFileName?: string;
  materialGroup?: string;
  densityKgPerDm3?: number;
  utsMpa?: number;
  hasDirectionalSurface?: boolean;
  compensationMode?: StepUnfoldRequest['compensationMode'];
  defaultKFactor?: number;
  shopRules?: StepUnfoldRequest['shopRules'];
  dxfExportVariant?: StepUnfoldRequest['dxfExportVariant'];
}

export async function unfoldStepModelPath(
  stepFilePath: string,
  options: UnfoldStepPathOptions = {},
): Promise<StepUnfoldManifest> {
  const fallbackName = stepFilePath.split(/[/\\]/).pop() || 'assembly.step';
  const request: StepUnfoldRequest = {
    requestId: crypto.randomUUID(),
    stepFilePath,
    displayFileName: options.displayFileName || fallbackName,
    materialGroup: options.materialGroup ?? 'Mild Steel',
    densityKgPerDm3: options.densityKgPerDm3 ?? 7.85,
    utsMpa: options.utsMpa ?? 420,
    hasDirectionalSurface: options.hasDirectionalSurface ?? false,
    compensationMode: options.compensationMode ?? 'shop_bend_deduction',
    defaultKFactor: options.defaultKFactor ?? 0.38,
    shopRules: options.shopRules ?? DEFAULT_SHOP_BEND_RULES,
    dxfExportVariant: options.dxfExportVariant ?? 'cypcut_annotated',
  };

  return getAppPlatform().compute.unfoldStepAssembly(request);
}

/**
 * Authorizes commercial limits / daily Trial quota (`3` files/day idempotent by file SHA-256)
 * and runs the 9-stage `SHSP` engine.
 */
export async function authorizeAndUnfoldStepPath(
  stepFilePath: string,
  options: UnfoldStepPathOptions & { alreadyAuthorizedSha256?: string | null } = {},
): Promise<{
  manifest: StepUnfoldManifest;
  fileSha256: string | null;
  quotaAuthorizedSha256: string | null;
}> {
  const displayFileName =
    options.displayFileName || stepFilePath.split(/[/\\]/).pop() || 'assembly.step';

  if (isWebPlatform()) {
    const stepBytes = await getAppPlatform().files.readBinaryFile(stepFilePath);
    await preflightWebStepRawBytes(stepBytes, displayFileName);
    const fileSha256 = await sha256Hex(stepBytes);
    const { quotaAuthorizedSha256 } = await ensureStepQuotaAuthorized({
      fileSha256,
      alreadyAuthorizedSha256: options.alreadyAuthorizedSha256,
    });

    const manifest = await unfoldStepModelPath(stepFilePath, {
      ...options,
      displayFileName,
    });
    return { manifest, fileSha256, quotaAuthorizedSha256 };
  }

  // Desktop Windows (.EXE / .MSI): Offline-first, 0 SaaS quota calls, up to 250 MB enforced in Rust IPC
  const manifest = await unfoldStepModelPath(stepFilePath, {
    ...options,
    displayFileName,
  });
  return { manifest, fileSha256: null, quotaAuthorizedSha256: null };
}

/**
 * Exports a single unfolded STEP part `.DXF` with strict Guest / PendingZalo anti-free-converter lock
 * AND mid-modal Trial quota verification if the file was initially previewed in Guest / PendingZalo mode.
 */
export async function exportStepPartDxfWithGuard(
  part: StepExtractedPartItem,
  variant: DxfExportVariant = 'cypcut_annotated',
  quotaContext?: {
    stepFilePath?: string | null;
    fileSha256?: string | null;
    alreadyAuthorizedSha256?: string | null;
  },
  namingContext?: {
    partCode?: string;
    materialGroup?: string;
    materialGrade?: string;
    quantity?: number;
  },
): Promise<{
  exported: boolean;
  blockedByGuest: boolean;
  savedPath: string | null;
  quotaAuthorizedSha256?: string | null;
}> {
  if (isWebGuestRestricted()) {
    openWebAuthModal({ initialTab: 'register', reason: 'export_dxf' });
    return { exported: false, blockedByGuest: true, savedPath: null };
  }

  let quotaAuthorizedSha256 = quotaContext?.alreadyAuthorizedSha256 ?? null;
  if (isWebPlatform() && quotaContext && (quotaContext.stepFilePath || quotaContext.fileSha256)) {
    const authRes = await ensureStepQuotaAuthorized(quotaContext);
    quotaAuthorizedSha256 = authRes.quotaAuthorizedSha256;
  }

  const targetPath =
    variant === 'clean_cut_only'
      ? part.cleanCutDxfPath || part.annotatedDxfPath
      : part.annotatedDxfPath || part.cleanCutDxfPath;

  if (!targetPath) {
    throw new Error('Chi tiết này không có bản vẽ trải phẳng 2D .DXF để xuất.');
  }

  let content = await getAppPlatform().files.readTextFile(targetPath);
  if (!verifyCypCutDxfStructure(content, variant).valid) {
    content = normalizeRawDxfToVariant(content, variant);
  }
  const defaultFileName = formatStandardizedPartDxfName({
    partCode: namingContext?.partCode,
    partName: part.partName || part.partId,
    thicknessMm: part.meta.detectedThicknessMm,
    materialGroup: namingContext?.materialGroup,
    materialGrade: namingContext?.materialGrade,
    quantity: namingContext?.quantity ?? Math.max(1, part.bomQuantity || 1),
    chirality: part.meta.mirrorPartnerFileId ? part.meta.chirality : 'symmetric',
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
    ...(quotaAuthorizedSha256 ? { quotaAuthorizedSha256 } : {}),
  };
}

function findMatchingStockForThickness(
  materials: MaterialStock[],
  selectedGroup: string | undefined,
  selectedGrade: string | undefined,
  detectedThicknessMm: number,
): MaterialStock | null {
  if (!materials.length || detectedThicknessMm <= 0) return null;

  const groupPool = selectedGroup
    ? materials.filter((m) => m.name === selectedGroup)
    : materials;
  const gradePool =
    selectedGrade && groupPool.some((m) => m.grade === selectedGrade)
      ? groupPool.filter((m) => m.grade === selectedGrade)
      : groupPool;

  const candidates = gradePool.length > 0 ? gradePool : groupPool.length > 0 ? groupPool : materials;
  let best: MaterialStock | null = null;
  let bestDiff = Infinity;

  for (const m of candidates) {
    const diff = Math.abs(m.thickness - detectedThicknessMm);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = m;
    }
  }

  return best && bestDiff <= 0.25 ? best : null;
}

export interface BuildStepQuotePartsParams {
  manifest: StepUnfoldManifest;
  selectedPartQuantities: ReadonlyMap<string, number>;
  selectedMaterialGroup?: string;
  selectedMaterialGrade?: string;
  hasDirectionalSurface?: boolean;
  materials?: MaterialStock[];
  defaultMachineId?: string;
  existingFiles: DxfFile[];
  fileSha256?: string | null;
}

export interface BuildStepQuotePartsResult {
  nextFiles: DxfFile[];
  analysisResults: Map<string, DxfAnalysisResult>;
  addedCount: number;
  mergedCount: number;
  updatedCount: number;
  primaryFileId: string | null;
}

/**
 * Converts checked unfolded STEP sheet-metal parts into verified `DxfFile` entries:
 * - Parses `Layer 0` contours via `analyzeDxfForParts` for exact `partPolygon` & `cutLength`
 * - Preserves full 3D `SheetMetalPartMeta`
 * - Deduplicates against `existingFiles` by `(canonicalGeometryHash, chirality)`
 * - Cross-links `mirrorPartnerFileId` between `'left'` and `'right'` chiral partners
 */
export async function buildAndMergeStepPartsIntoQuote(
  params: BuildStepQuotePartsParams,
): Promise<BuildStepQuotePartsResult> {
  const {
    manifest,
    selectedPartQuantities,
    selectedMaterialGroup,
    selectedMaterialGrade,
    hasDirectionalSurface,
    materials = [],
    defaultMachineId,
    existingFiles,
  } = params;

  const nextFiles: DxfFile[] = existingFiles.map((f) => ({
    ...f,
    ...(f.sheetMetalMeta ? { sheetMetalMeta: { ...f.sheetMetalMeta } } : {}),
  }));
  const analysisResults = new Map<string, DxfAnalysisResult>();
  const fileIdByPartId = new Map<string, string>();

  let addedCount = 0;
  let mergedCount = 0;
  let updatedCount = 0;
  let primaryFileId: string | null = null;

  const eligibleParts = manifest.uniqueParts.filter(
    (p) =>
      (p.classification === 'flat_sheet' || p.classification === 'folded_sheet') &&
      p.unfoldSuccess &&
      (selectedPartQuantities.get(p.partId) ?? 0) >= 1,
  );

  for (const part of eligibleParts) {
    const qty = Math.max(1, Math.round(selectedPartQuantities.get(part.partId) || part.bomQuantity || 1));
    const dxfPath = part.annotatedDxfPath || part.cleanCutDxfPath;
    const cutGeometryDxfPath = part.cleanCutDxfPath || part.annotatedDxfPath;
    if (!dxfPath || !cutGeometryDxfPath) continue;

    // Prefer pure Layer 0 `cleanCutDxfPath` for verified cutting contour & cutLength extraction
    const analysis = await analyzeDxfForParts(cutGeometryDxfPath);
    analysisResults.set(dxfPath, analysis);
    if (cutGeometryDxfPath !== dxfPath) {
      analysisResults.set(cutGeometryDxfPath, analysis);
    }
    const primarySplit = analysis.parts[0];

    const fallbackWidth = Math.max(1, part.flatWidthMm || part.bbox3DMm.x || 50);
    const fallbackHeight = Math.max(1, part.flatHeightMm || part.bbox3DMm.y || 50);

    const partPolygon: DxfFile['partPolygon'] = primarySplit
      ? {
          exterior: primarySplit.exteriorPolygon,
          holes: primarySplit.holePolygons,
          internalLines: primarySplit.internalLines,
          boundingBox: primarySplit.boundingBox,
        }
      : {
          exterior: [
            [0, 0],
            [fallbackWidth, 0],
            [fallbackWidth, fallbackHeight],
            [0, fallbackHeight],
          ],
          holes: [],
          boundingBox: {
            minX: 0,
            minY: 0,
            maxX: fallbackWidth,
            maxY: fallbackHeight,
            width: fallbackWidth,
            height: fallbackHeight,
          },
        };

    const metadata: NonNullable<DxfFile['metadata']> = primarySplit
      ? {
          cutLength: primarySplit.estimatedCutLength,
          pierceCount: 1 + primarySplit.holeCount,
          area: Math.round(primarySplit.boundingBox.width * primarySplit.boundingBox.height * 100) / 100,
          dimensions: {
            width: Math.round(primarySplit.boundingBox.width * 100) / 100,
            height: Math.round(primarySplit.boundingBox.height * 100) / 100,
          },
          holeDetails: primarySplit.holePolygons.map((h) => ({
            perimeter: Math.round(calculatePolygonPerimeter(h) * 100) / 100,
          })),
        }
      : {
          cutLength: Math.round(2 * (fallbackWidth + fallbackHeight) * 100) / 100,
          pierceCount: 1,
          area: Math.round(fallbackWidth * fallbackHeight * 100) / 100,
          dimensions: {
            width: Math.round(fallbackWidth * 100) / 100,
            height: Math.round(fallbackHeight * 100) / 100,
          },
          holeDetails: [],
        };

    const roundedDetectedT = Math.round((part.meta.detectedThicknessMm || 0) * 100) / 100;
    const matchedStock = findMatchingStockForThickness(
      materials,
      selectedMaterialGroup,
      selectedMaterialGrade,
      roundedDetectedT,
    );
    const matFields: Partial<DxfFile> = matchedStock
      ? buildDxfMaterialFieldsFromStock(matchedStock)
      : {
          materialGroup: selectedMaterialGroup || undefined,
          materialGrade: selectedMaterialGrade || undefined,
          materialThickness: roundedDetectedT > 0 ? roundedDetectedT : undefined,
        };

    const sourceStepName = part.meta.sourceStepFileName || manifest.sourceFileName;
    const stepSolidId = part.meta.stepSolidId || part.partId;
    const canonicalHash = part.meta.canonicalGeometryHash?.trim() || undefined;
    const chirality = part.meta.chirality || 'symmetric';

    const hasDirectionalGrain = Boolean(
      hasDirectionalSurface ||
        part.meta.hasDirectionalGrain ||
        part.meta.dfmWarnings?.some(
          (w) =>
            w.code === 'SURFACE_GRAIN_OR_CSINK_NO_MIRROR' &&
            (w.severity === 'info' || /grain|thớ/i.test(`${w.messageEn} ${w.messageVi}`)),
        ),
    );

    const roundedBbox3D =
      part.bbox3DMm &&
      Number.isFinite(part.bbox3DMm.x) &&
      Number.isFinite(part.bbox3DMm.y) &&
      Number.isFinite(part.bbox3DMm.z)
        ? {
            x: Math.round(part.bbox3DMm.x * 100) / 100,
            y: Math.round(part.bbox3DMm.y * 100) / 100,
            z: Math.round(part.bbox3DMm.z * 100) / 100,
          }
        : undefined;

    const cleanSha = params.fileSha256?.trim() || part.meta.sourceStepSha256?.trim() || undefined;

    const enrichedMeta: SheetMetalPartMeta = {
      ...part.meta,
      sourceFormat: 'step_3d',
      sourceStepFileName: sourceStepName,
      ...(cleanSha ? { sourceStepSha256: cleanSha } : {}),
      ...(roundedBbox3D ? { bbox3DMm: roundedBbox3D } : {}),
      stepSolidId,
      canonicalGeometryHash: canonicalHash,
      chirality,
      hasDirectionalGrain,
      ...(part.cleanCutDxfPath ? { cleanCutDxfPath: part.cleanCutDxfPath } : {}),
    };

    const hasMirrorPartner =
      Boolean(part.meta.mirrorPartnerFileId) ||
      Boolean(
        canonicalHash &&
          (chirality === 'left' || chirality === 'right') &&
          nextFiles.some(
            (f) =>
              f.sheetMetalMeta?.canonicalGeometryHash === canonicalHash &&
              f.sheetMetalMeta?.chirality === (chirality === 'left' ? 'right' : 'left'),
          ),
      );
    const chiralitySuffix =
      hasMirrorPartner && chirality === 'left'
        ? '_VeTrai_L'
        : hasMirrorPartner && chirality === 'right'
          ? '_VePhai_R'
          : '';
    const cleanPartBase = part.partName.replace(/\.(dxf|step|stp)$/i, '').trim() || part.partId;
    const displayDxfName =
      chiralitySuffix && !/(_L|_R|trai|phai|left|right)$/i.test(cleanPartBase)
        ? `${cleanPartBase}${chiralitySuffix}.dxf`
        : `${cleanPartBase}.dxf`;

    // Check existingFiles for canonicalGeometryHash + chirality match
    const existingIdx = canonicalHash
      ? nextFiles.findIndex(
          (f) =>
            f.sheetMetalMeta?.canonicalGeometryHash === canonicalHash &&
            (f.sheetMetalMeta?.chirality || 'symmetric') === chirality,
        )
      : -1;

    if (existingIdx >= 0) {
      const existing = nextFiles[existingIdx];
      const isSameSourceSolid =
        existing.sheetMetalMeta?.sourceStepFileName === sourceStepName &&
        existing.sheetMetalMeta?.stepSolidId === stepSolidId;

      if (isSameSourceSolid) {
        // Re-importing the exact same STEP solid (e.g. updated material or K-factor) -> update in-place
        nextFiles[existingIdx] = {
          ...existing,
          name: displayDxfName,
          path: dxfPath,
          quantity: qty,
          status: 'ok',
          preview: part.meta.isometricThumbDataUrl || existing.preview,
          metadata,
          partPolygon,
          isFromMultiPart: false,
          sheetMetalMeta: {
            ...enrichedMeta,
            ...(existing.sheetMetalMeta?.manualBendStrokesOverride !== undefined
              ? { manualBendStrokesOverride: existing.sheetMetalMeta.manualBendStrokesOverride }
              : {}),
          },
          ...matFields,
          machine: existing.machine || defaultMachineId || undefined,
          unitFabricationCost: undefined,
          totalFabricationCost: undefined,
          bendingCost: undefined,
          editVersion: (existing.editVersion || 0) + 1,
        };
        updatedCount++;
      } else {
        // Identical 3D part from a second STEP sub-assembly -> merge quantity and backfill any missing STEP metadata!
        const backfilledMeta: SheetMetalPartMeta = existing.sheetMetalMeta
          ? {
              ...existing.sheetMetalMeta,
              ...(existing.sheetMetalMeta.bbox3DMm || !enrichedMeta.bbox3DMm
                ? {}
                : { bbox3DMm: enrichedMeta.bbox3DMm }),
              ...(existing.sheetMetalMeta.sourceStepSha256 || !enrichedMeta.sourceStepSha256
                ? {}
                : { sourceStepSha256: enrichedMeta.sourceStepSha256 }),
              ...(existing.sheetMetalMeta.isometricThumbDataUrl ||
              !enrichedMeta.isometricThumbDataUrl
                ? {}
                : { isometricThumbDataUrl: enrichedMeta.isometricThumbDataUrl }),
              ...(existing.sheetMetalMeta.cleanCutDxfPath || !enrichedMeta.cleanCutDxfPath
                ? {}
                : { cleanCutDxfPath: enrichedMeta.cleanCutDxfPath }),
            }
          : enrichedMeta;
        nextFiles[existingIdx] = {
          ...existing,
          quantity: (existing.quantity || 1) + qty,
          preview: existing.preview || part.meta.isometricThumbDataUrl,
          sheetMetalMeta: backfilledMeta,
          unitFabricationCost: undefined,
          totalFabricationCost: undefined,
          bendingCost: undefined,
          editVersion: (existing.editVersion || 0) + 1,
        };
        mergedCount++;
      }

      fileIdByPartId.set(part.partId, nextFiles[existingIdx].id);
      if (!primaryFileId) primaryFileId = nextFiles[existingIdx].id;
    } else {
      const newId = `step-${crypto.randomUUID()}`;
      const newDxfFile: DxfFile = {
        id: newId,
        name: displayDxfName,
        path: dxfPath,
        size: 0,
        quantity: qty,
        selected: true,
        status: 'ok',
        operations: [],
        preview: part.meta.isometricThumbDataUrl,
        metadata,
        partPolygon,
        isFromMultiPart: false,
        sheetMetalMeta: enrichedMeta,
        ...matFields,
        ...(defaultMachineId ? { machine: defaultMachineId } : {}),
        editVersion: 1,
      };
      nextFiles.push(newDxfFile);
      fileIdByPartId.set(part.partId, newId);
      if (!primaryFileId) primaryFileId = newId;
      addedCount++;
    }
  }

  // Cross-link Left / Right chiral mirror partners using real `DxfFile.id`
  for (const part of eligibleParts) {
    const myFileId = fileIdByPartId.get(part.partId);
    if (!myFileId) continue;

    let partnerFileId: string | undefined;
    if (part.meta.mirrorPartnerFileId && fileIdByPartId.has(part.meta.mirrorPartnerFileId)) {
      partnerFileId = fileIdByPartId.get(part.meta.mirrorPartnerFileId);
    } else if (
      part.meta.canonicalGeometryHash &&
      (part.meta.chirality === 'left' || part.meta.chirality === 'right')
    ) {
      const oppositeChirality = part.meta.chirality === 'left' ? 'right' : 'left';
      const oppositeFile = nextFiles.find(
        (f) =>
          f.id !== myFileId &&
          f.sheetMetalMeta?.canonicalGeometryHash === part.meta.canonicalGeometryHash &&
          f.sheetMetalMeta?.chirality === oppositeChirality,
      );
      partnerFileId = oppositeFile?.id;
    }

    if (partnerFileId) {
      const idx = nextFiles.findIndex((f) => f.id === myFileId);
      if (idx >= 0 && nextFiles[idx].sheetMetalMeta) {
        nextFiles[idx] = {
          ...nextFiles[idx],
          sheetMetalMeta: {
            ...nextFiles[idx].sheetMetalMeta!,
            mirrorPartnerFileId: partnerFileId,
          },
        };
      }
      const partnerIdx = nextFiles.findIndex((f) => f.id === partnerFileId);
      if (
        partnerIdx >= 0 &&
        nextFiles[partnerIdx].sheetMetalMeta &&
        !nextFiles[partnerIdx].sheetMetalMeta!.mirrorPartnerFileId
      ) {
        nextFiles[partnerIdx] = {
          ...nextFiles[partnerIdx],
          sheetMetalMeta: {
            ...nextFiles[partnerIdx].sheetMetalMeta!,
            mirrorPartnerFileId: myFileId,
          },
        };
      }
    }
  }

  return {
    nextFiles,
    analysisResults,
    addedCount,
    mergedCount,
    updatedCount,
    primaryFileId,
  };
}
