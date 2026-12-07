import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mui/x-data-grid/locales', () => ({ viVN: {}, enUS: {} }));
vi.mock('../services/pdfService', () => ({
  generateAndSavePdf: vi.fn().mockResolvedValue(true),
  shareOrDownloadQuotePdf: vi.fn().mockResolvedValue({ method: 'download' }),
}));
vi.mock('../services/excelExportService', () => ({
  exportQuoteDetailToExcel: vi.fn().mockResolvedValue(true),
  exportBusinessReportToExcel: vi.fn().mockResolvedValue(true),
}));
vi.mock('../services/jobSheetPdfService', () => ({
  generateAndSaveJobSheetPdf: vi.fn().mockResolvedValue(true),
}));
vi.mock('../services/vietQrService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/vietQrService')>();
  return {
    ...actual,
    generateVietQrDataUrl: vi.fn().mockResolvedValue('data:image/png;base64,VIETQR'),
  };
});

import { findDuplicatePartsForFilesBatch } from '@smart-cut/core/services/duplicateDetectionService';
import type { StepExtractedPartItem, StepUnfoldManifest } from '@smart-cut/core/types';
import { useI18n } from '../i18n';
import {
  resetPlatformForTests,
  setAppPlatformForTests,
  setPlatformModeForTests,
} from '../platform';
import { createWebPlatform, getWebCloudSyncManager } from '../platform/web/WebPlatform';
import {
  saveStoredSaasSession,
  setSaasJsonTransport,
  type SaasMeResponse,
} from '../platform/web/saasApiClient';
import { setResponsiveWidthOverrideForTests } from '../hooks/useResponsiveLayout';
import {
  resetWebGuestModeForTests,
  setWebGuestLicenseState,
  subscribeWebAuthModal,
  type WebGuestPromptRequest,
} from '../services/webGuestMode';
import {
  MAX_GUEST_STEP_BYTES,
  MAX_WEB_STEP_BYTES,
  StepCommercialGuardError,
  authorizeAndUnfoldStepPath,
  buildAndMergeStepPartsIntoQuote,
  exportStepPartDxfWithGuard,
  preflightWebStepRawBytes,
} from '../services/stepUnfoldService';
import {
  applyStepPbrMaterialsToObject3D,
  inspectGlbBinaryMaterials,
  updateStepPbrHighlightMode,
} from '../components/StepInspector/glbSceneBuilder';
import { resolveLayerVisuals } from '../components/StepInspector/StepFlatPattern2DViewer';
import StepAssemblyInspectorModal from '../components/StepInspector/StepAssemblyInspectorModal';
import FileUpload from '../pages/FileUpload';
import PartLibrary from '../pages/PartLibrary';
import Summary from '../pages/Summary';
import { useQuoteStore } from '../stores/quoteStore';
import { saveQuote } from '../services/quoteService';
import { runNestingWorkflow } from '../services/nestingService';
import {
  buildNestingSheetDxf,
  extractRawPartEntitiesFromDxfContent,
  loadNestingPartGeometryCache,
  resolveItemSources,
} from '../services/nestingDxfExportService';
import * as THREE from 'three';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const FIXTURES_DIR = path.join(REPO_ROOT, 'step-unfold-engine', 'tests', 'fixtures');
const SQL_WASM_PATH = path.resolve(__dirname, '../../public/wasm/sql-wasm.wasm');

async function bootInMemoryWebPlatform() {
  resetPlatformForTests();
  setPlatformModeForTests('web');
  const platform = await createWebPlatform({
    disableIndexedDb: true,
    locateSqlWasm: () => SQL_WASM_PATH,
    syncDebounceMs: 60_000,
    skipAutoSessionInit: true,
  });
  setAppPlatformForTests(platform);
  await platform.database.execute(
    `INSERT OR REPLACE INTO settings (key, value) VALUES
      ('currency_symbol', '₫'),
      ('currency_code', 'VND'),
      ('default_price_markup', '10'),
      ('default_material_markup', '5'),
      ('bending_enabled_auto', 'true'),
      ('bending_base_rate_per_stroke', '3500'),
      ('free_pierces', '5')`,
  );
  return platform;
}

function makeSaasMe(overrides?: {
  status?: 'Active' | 'Trial' | 'PendingZalo';
  stepUsed?: number;
  unlimited?: boolean;
}): SaasMeResponse {
  const nowSec = Math.floor(Date.now() / 1000);
  const status = overrides?.status ?? 'Trial';
  const unlimited = overrides?.unlimited ?? status === 'Active';
  return {
    user: {
      id: 'usr_step_1',
      email: null,
      company_name: 'Xưởng Laser 3D Minh Tâm',
      phone: '0912345678',
      phone_e164: '+84912345678',
      phone_display: '0912345678',
      lead_status: status === 'PendingZalo' ? 'pending_zalo' : 'trial_active',
    },
    license: {
      key: 'SCQ-WEB-STEP-0001',
      plan: status === 'Active' ? 'subscription_1y' : status === 'PendingZalo' ? 'trial_pending' : 'trial_30d',
      status,
      issued_at: nowSec - 3600,
      expires_at: status === 'PendingZalo' ? nowSec : nowSec + 29 * 86400,
      days_left: status === 'PendingZalo' ? 0 : 29,
      revoked: false,
    },
    verification: {
      status: status === 'PendingZalo' ? 'pending_zalo' : 'verified',
      zalo_verify_code: 'SC-3D99',
      zalo_contact_phone: '0377472967',
      verified_at: status === 'PendingZalo' ? null : nowSec - 1800,
    },
    daily_usage: {
      date_vn: '2026-12-02',
      quotes_used: 0,
      quotes_limit: 5,
      minicad_used: 0,
      minicad_limit: 5,
      step_imports_used: overrides?.stepUsed ?? 0,
      step_imports_limit: 3,
      unlimited,
      reset_at_vn: '2026-12-03T00:00:00+07:00',
    },
    workspace: {
      id: 'ws_step_1',
      db_revision: 1,
      db_sha256: null,
      db_size_bytes: 0,
      storage_used_bytes: 0,
      storage_quota_bytes: 524_288_000,
      updated_at: nowSec,
    },
    server_time: nowSec,
  };
}

describe('Milestone 3 — STEP 3D & Sheet Metal Inspector UI + Commercial Guest/Trial Quota', () => {
  beforeEach(() => {
    localStorage.clear();
    useQuoteStore.getState().resetQuote();
    useI18n.getState().setLanguage('vi');
    resetWebGuestModeForTests();
    setResponsiveWidthOverrideForTests(1440);
    setSaasJsonTransport(null);
  });

  afterEach(() => {
    cleanup();
    setSaasJsonTransport(null);
    setResponsiveWidthOverrideForTests(null);
    resetWebGuestModeForTests();
    resetPlatformForTests();
  });

  it('enforces Guest/PendingZalo <= 15 MB limit & locked DXF export, Trial 3 files/day SHA-256 idempotency, Web <= 80 MB ceiling, and Paid/Desktop unlimited', async () => {
    const platform = await bootInMemoryWebPlatform();
    const authEvents: WebGuestPromptRequest[] = [];
    const unsubAuth = subscribeWebAuthModal((req) => authEvents.push(req));

    try {
      // 1. Guest mode: > 15 MB STEP file blocked BEFORE WASM & opens SaasAuthGate
      setWebGuestLicenseState({ state: 'NotActivated' });
      const oversizedGuestBytes = new Uint8Array(MAX_GUEST_STEP_BYTES + 1024);
      oversizedGuestBytes.set(new TextEncoder().encode('ISO-10303-21;'), 0);

      await expect(
        preflightWebStepRawBytes(oversizedGuestBytes, 'huge_guest.step'),
      ).rejects.toMatchObject({
        name: 'StepCommercialGuardError',
        code: 'GUEST_SIZE_LIMIT',
      });
      expect(authEvents.some((e) => e.reason === 'step_guest_limit')).toBe(true);

      // 2. Guest mode: <= 15 MB real STEP file unfolds cleanly with ZERO /saas/usage/consume network calls
      let consumeCalls = 0;
      setSaasJsonTransport(async () => {
        consumeCalls++;
        return { status: 500, body: '{"error":"unexpected"}' };
      });
      const bracketBytes = new Uint8Array(
        fs.readFileSync(path.join(FIXTURES_DIR, 'l_bracket_90deg.step')),
      );
      const vfsBracketPath = await platform.files.ingestBinaryFile(
        'l_bracket_90deg.step',
        bracketBytes,
      );
      const guestUnfold = await authorizeAndUnfoldStepPath(vfsBracketPath, {
        displayFileName: 'l_bracket_90deg.step',
      });
      expect(guestUnfold.manifest.uniqueParts).toHaveLength(1);
      expect(consumeCalls).toBe(0);

      // 3. Guest & PendingZalo: DXF export is strictly locked and NEVER calls dialogs.saveTextOutput
      const saveSpy = vi.spyOn(platform.dialogs, 'saveTextOutput');
      authEvents.length = 0;
      const guestExport = await exportStepPartDxfWithGuard(
        guestUnfold.manifest.uniqueParts[0],
        'cypcut_annotated',
      );
      expect(guestExport).toEqual({
        exported: false,
        blockedByGuest: true,
        savedPath: null,
      });
      expect(saveSpy).not.toHaveBeenCalled();
      expect(authEvents.some((e) => e.reason === 'export_dxf')).toBe(true);

      // PendingZalo behaves identically (<= 15 MB allowed without server quota error, DXF export locked)
      saveStoredSaasSession({
        accessToken: 'tok_pending',
        me: makeSaasMe({ status: 'PendingZalo' }),
        fetchedAtMs: Date.now(),
      });
      setWebGuestLicenseState({
        state: 'PendingZalo',
        zalo_verify_code: 'SC-3D99',
        zalo_contact_phone: '0377472967',
        phone_display: '0912345678',
        company_name: 'Xưởng Laser 3D Minh Tâm',
      });
      const pendingUnfold = await authorizeAndUnfoldStepPath(vfsBracketPath);
      expect(pendingUnfold.manifest.uniqueParts).toHaveLength(1);
      expect(consumeCalls).toBe(0);

      // 4. Trial mode: > 80 MB or non-ISO-10303-21 file rejected BEFORE consuming any Trial quota turn!
      saveStoredSaasSession({
        accessToken: 'tok_trial',
        me: makeSaasMe({ status: 'Trial', stepUsed: 0 }),
        fetchedAtMs: Date.now(),
      });
      setWebGuestLicenseState({
        state: 'Trial',
        started_at: 1000,
        trial_end: Math.floor(Date.now() / 1000) + 86400 * 29,
        days_left: 29,
      });

      const seenIdempotencyKeys = new Set<string>();
      const transportCalls: string[] = [];
      setSaasJsonTransport(async (endpoint, _method, _token, bodyJson) => {
        if (endpoint === '/saas/usage/consume') {
          const parsed = JSON.parse(bodyJson || '{}') as {
            action: string;
            idempotency_key: string;
          };
          transportCalls.push(`${parsed.action}:${parsed.idempotency_key}`);
          if (seenIdempotencyKeys.has(parsed.idempotency_key)) {
            return {
              status: 200,
              body: JSON.stringify({
                ok: true,
                deduplicated: true,
                action: 'step_import',
                used: seenIdempotencyKeys.size,
                limit: 3,
                unlimited: false,
                reset_at_vn: '2026-12-03T00:00:00+07:00',
                daily_usage: {
                  date_vn: '2026-12-02',
                  quotes_used: 0,
                  quotes_limit: 5,
                  minicad_used: 0,
                  minicad_limit: 5,
                  step_imports_used: seenIdempotencyKeys.size,
                  step_imports_limit: 3,
                  unlimited: false,
                  reset_at_vn: '2026-12-03T00:00:00+07:00',
                },
              }),
            };
          }
          if (seenIdempotencyKeys.size >= 3) {
            return {
              status: 429,
              body: JSON.stringify({
                error: 'daily_trial_limit_reached',
                action: 'step_import',
                used: 3,
                limit: 3,
                reset_at_vn: '2026-12-03T00:00:00+07:00',
                zalo_contact_phone: '0377472967',
                daily_usage: {
                  date_vn: '2026-12-02',
                  quotes_used: 0,
                  quotes_limit: 5,
                  minicad_used: 0,
                  minicad_limit: 5,
                  step_imports_used: 3,
                  step_imports_limit: 3,
                  unlimited: false,
                  reset_at_vn: '2026-12-03T00:00:00+07:00',
                },
              }),
            };
          }
          seenIdempotencyKeys.add(parsed.idempotency_key);
          return {
            status: 200,
            body: JSON.stringify({
              ok: true,
              deduplicated: false,
              action: 'step_import',
              used: seenIdempotencyKeys.size,
              limit: 3,
              unlimited: false,
              reset_at_vn: '2026-12-03T00:00:00+07:00',
              daily_usage: {
                date_vn: '2026-12-02',
                quotes_used: 0,
                quotes_limit: 5,
                minicad_used: 0,
                minicad_limit: 5,
                step_imports_used: seenIdempotencyKeys.size,
                step_imports_limit: 3,
                unlimited: false,
                reset_at_vn: '2026-12-03T00:00:00+07:00',
              },
            }),
          };
        }
        return { status: 404, body: '{}' };
      });

      const badSpoofPath = await platform.files.ingestBinaryFile(
        'spoof.step',
        new TextEncoder().encode('NOT A STEP FILE'),
      );
      await expect(authorizeAndUnfoldStepPath(badSpoofPath)).rejects.toMatchObject({
        code: 'INVALID_ISO_STEP',
      });
      expect(transportCalls).toHaveLength(0);

      const over80Mb = new Uint8Array(MAX_WEB_STEP_BYTES + 16);
      over80Mb.set(new TextEncoder().encode('ISO-10303-21;'), 0);
      await expect(preflightWebStepRawBytes(over80Mb, 'huge_81mb.step')).rejects.toMatchObject({
        code: 'WEB_SIZE_LIMIT',
      });
      expect(transportCalls).toHaveLength(0);

      // Consume 3 distinct fixtures on Trial -> 1/3, 2/3, 3/3
      const trialFixtures = [
        'l_bracket_30deg.step',
        'l_bracket_45deg.step',
        'l_bracket_90deg.step',
      ];
      let firstSha: string | null = null;
      let firstPath = '';
      for (const fx of trialFixtures) {
        const bytes = new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, fx)));
        const p = await platform.files.ingestBinaryFile(fx, bytes);
        const res = await authorizeAndUnfoldStepPath(p, { displayFileName: fx });
        expect(res.fileSha256).toMatch(/^[0-9a-f]{64}$/);
        if (!firstSha) {
          firstSha = res.fileSha256;
          firstPath = p;
        }
      }
      expect(seenIdempotencyKeys.size).toBe(3);

      // Live re-unfold with alreadyAuthorizedSha256 makes 0 extra network calls;
      // Full re-upload of file #1 hits server SHA-256 idempotency and STILL succeeds at 3/3!
      const countBeforeLive = transportCalls.length;
      await authorizeAndUnfoldStepPath(firstPath, {
        alreadyAuthorizedSha256: firstSha,
        compensationMode: 'k_factor',
        defaultKFactor: 0.44,
      });
      expect(transportCalls.length).toBe(countBeforeLive);

      const reuploadSameFile = await authorizeAndUnfoldStepPath(firstPath);
      expect(reuploadSameFile.fileSha256).toBe(firstSha);

      // 4th distinct STEP file on Trial -> rejected with TRIAL_DAILY_LIMIT (3/3)
      const fourthBytes = new Uint8Array(
        fs.readFileSync(path.join(FIXTURES_DIR, 'l_bracket_135deg.step')),
      );
      const fourthPath = await platform.files.ingestBinaryFile('l_bracket_135deg.step', fourthBytes);
      await expect(authorizeAndUnfoldStepPath(fourthPath)).rejects.toBeInstanceOf(
        StepCommercialGuardError,
      );
      await expect(authorizeAndUnfoldStepPath(fourthPath)).rejects.toMatchObject({
        code: 'TRIAL_DAILY_LIMIT',
      });

      // Trial user CAN export DXF for already-unfolded parts
      saveSpy.mockResolvedValueOnce('Part_cypcut.dxf');
      const trialExport = await exportStepPartDxfWithGuard(
        guestUnfold.manifest.uniqueParts[0],
        'cypcut_annotated',
      );
      expect(trialExport.exported).toBe(true);
      expect(trialExport.blockedByGuest).toBe(false);
      expect(saveSpy).toHaveBeenCalledTimes(1);

      // 5. Paid Active Web account -> 4th distinct STEP file succeeds without restriction
      saveStoredSaasSession({
        accessToken: 'tok_active',
        me: makeSaasMe({ status: 'Active', unlimited: true }),
        fetchedAtMs: Date.now(),
      });
      setWebGuestLicenseState({
        state: 'Active',
        license_key: 'SCQ-PRO-0001',
        plan: 'subscription_1y',
        lease_exp: Math.floor(Date.now() / 1000) + 86400 * 300,
        license_exp: Math.floor(Date.now() / 1000) + 86400 * 300,
        next_verify_due_at: Math.floor(Date.now() / 1000) + 300,
      });
      const paidFourth = await authorizeAndUnfoldStepPath(fourthPath);
      expect(paidFourth.manifest.uniqueParts).toHaveLength(1);

      // 6. Desktop Windows (.EXE / Tauri mode) -> bypasses Web Trial quota completely with ZERO SaaS network calls
      setPlatformModeForTests('tauri');
      let desktopQuotaCalls = 0;
      setSaasJsonTransport(async () => {
        desktopQuotaCalls++;
        return { status: 500, body: '{}' };
      });
      const desktopRes = await authorizeAndUnfoldStepPath(fourthPath, {
        displayFileName: 'desktop_assembly.step',
      });
      expect(desktopRes.fileSha256).toBeNull();
      expect(desktopRes.manifest.uniqueParts).toHaveLength(1);
      expect(desktopQuotaCalls).toBe(0);
      setPlatformModeForTests('web');
    } finally {
      unsubAuth();
    }
  });

  it('parses preview.glb PBR material groups (BASE_SHEET, BEND_ZONE, AUTO_RIP_SEAM), deduplicates (canonicalGeometryHash, chirality), and links L/R mirrorPartnerFileId + saved quote duplicates', async () => {
    const platform = await bootInMemoryWebPlatform();

    // 1. Inspect GLB materials:
    // - closed_box_autorip.step (sharp corners + ripped vertical seams) -> BASE_SHEET + AUTO_RIP_SEAM
    // - l_bracket_90deg.step (filleted bend R_i = 2.0 mm) -> BASE_SHEET + BEND_ZONE
    const boxBytes = new Uint8Array(
      fs.readFileSync(path.join(FIXTURES_DIR, 'closed_box_autorip.step')),
    );
    const boxPath = await platform.files.ingestBinaryFile('closed_box_autorip.step', boxBytes);
    setWebGuestLicenseState({
      state: 'Active',
      license_key: 'SCQ-PRO-0001',
      plan: 'subscription_1y',
      lease_exp: 9999999999,
      license_exp: 9999999999,
      next_verify_due_at: 9999999999,
    });
    const { manifest: boxManifest } = await authorizeAndUnfoldStepPath(boxPath, {
      displayFileName: 'closed_box_autorip.step',
    });
    const boxPart = boxManifest.uniqueParts[0];
    expect(boxPart.previewMeshGlbPath).toBeTruthy();
    const glbBytes = await platform.files.readBinaryFile(boxPart.previewMeshGlbPath!);
    const glbSummary = inspectGlbBinaryMaterials(glbBytes);
    expect(glbSummary.hasBaseSheet).toBe(true);
    expect(glbSummary.hasAutoRipSeam).toBe(true);
    expect(glbSummary.totalTriangles).toBeGreaterThan(20);

    const filletedBytes = new Uint8Array(
      fs.readFileSync(path.join(FIXTURES_DIR, 'l_bracket_90deg.step')),
    );
    const filletedPath = await platform.files.ingestBinaryFile('l_bracket_90deg.step', filletedBytes);
    const { manifest: filletedManifest } = await authorizeAndUnfoldStepPath(filletedPath, {
      displayFileName: 'l_bracket_90deg.step',
    });
    const filletedGlb = await platform.files.readBinaryFile(
      filletedManifest.uniqueParts[0].previewMeshGlbPath!,
    );
    const filletedSummary = inspectGlbBinaryMaterials(filletedGlb);
    expect(filletedSummary.hasBaseSheet).toBe(true);
    expect(filletedSummary.hasBendZone).toBe(true);

    // 2. Unfold multi-level assembly with L/R mirrors, identical parts, bolts, and tubes
    const asmBytes = new Uint8Array(
      fs.readFileSync(path.join(FIXTURES_DIR, 'assembly_multilevel_lr.step')),
    );
    const asmPath = await platform.files.ingestBinaryFile('assembly_multilevel_lr.step', asmBytes);
    const { manifest: asmManifest } = await authorizeAndUnfoldStepPath(asmPath, {
      displayFileName: 'assembly_multilevel_lr.step',
    });

    const sheetParts = asmManifest.uniqueParts.filter(
      (p) =>
        (p.classification === 'flat_sheet' || p.classification === 'folded_sheet') &&
        p.unfoldSuccess,
    );
    expect(sheetParts.length).toBeGreaterThanOrEqual(3); // U-channel (x2) + Left chiral + Right chiral

    const qtyMap = new Map<string, number>();
    for (const sp of sheetParts) {
      qtyMap.set(sp.partId, sp.bomQuantity);
    }

    const push1 = await buildAndMergeStepPartsIntoQuote({
      manifest: asmManifest,
      selectedPartQuantities: qtyMap,
      selectedMaterialGroup: 'Mild Steel',
      selectedMaterialGrade: 'A36',
      existingFiles: [],
    });
    expect(push1.addedCount).toBe(sheetParts.length);
    expect(push1.mergedCount).toBe(0);

    const leftFile = push1.nextFiles.find((f) => f.sheetMetalMeta?.chirality === 'left');
    const rightFile = push1.nextFiles.find((f) => f.sheetMetalMeta?.chirality === 'right');
    expect(leftFile).toBeDefined();
    expect(rightFile).toBeDefined();
    expect(leftFile!.id).not.toBe(rightFile!.id);
    // Cross-linked mirrorPartnerFileId!
    expect(leftFile!.sheetMetalMeta?.mirrorPartnerFileId).toBe(rightFile!.id);
    expect(rightFile!.sheetMetalMeta?.mirrorPartnerFileId).toBe(leftFile!.id);

    // 2b. Verify real Rust/WASM Sparrow Nesting (`runNestingWorkflow`) nests all unfolded STEP 2D blanks end-to-end!
    const totalExpectedDemand = push1.nextFiles.reduce((acc, f) => acc + (f.quantity || 1), 0);
    const nestingRes = await runNestingWorkflow(push1.nextFiles, 1250, 5, 2, 'quick', 2500);
    expect(nestingRes.success).toBe(true);
    expect(nestingRes.data).toBeDefined();
    expect(nestingRes.data!.itemsPlaced).toBe(totalExpectedDemand);
    expect(nestingRes.data!.utilization).toBeGreaterThan(0);
    expect(nestingRes.data!.svgString).toContain('<svg');

    // 3. Importing another STEP assembly containing the SAME canonicalGeometryHash + chirality merges quantity (while keeping L vs R distinct!)
    const secondAssemblyManifest: StepUnfoldManifest = {
      ...asmManifest,
      sourceFileName: 'second_subassembly.step',
      uniqueParts: sheetParts.map((p) => ({
        ...p,
        partName: `Renamed_${p.partName}`,
        meta: {
          ...p.meta,
          sourceStepFileName: 'second_subassembly.step',
          stepSolidId: `other_${p.partId}`,
        },
      })),
    };
    const push2 = await buildAndMergeStepPartsIntoQuote({
      manifest: secondAssemblyManifest,
      selectedPartQuantities: qtyMap,
      selectedMaterialGroup: 'Mild Steel',
      selectedMaterialGrade: 'A36',
      existingFiles: push1.nextFiles,
    });
    expect(push2.nextFiles).toHaveLength(push1.nextFiles.length);
    expect(push2.mergedCount).toBe(sheetParts.length);
    const mergedLeft = push2.nextFiles.find((f) => f.id === leftFile!.id)!;
    expect(mergedLeft.quantity).toBe(leftFile!.quantity * 2);

    // 4. Re-importing the exact same (sourceStepFileName, stepSolidId) updates in-place WITHOUT doubling quantity!
    const pushReimport = await buildAndMergeStepPartsIntoQuote({
      manifest: asmManifest,
      selectedPartQuantities: qtyMap,
      selectedMaterialGroup: 'Stainless Steel',
      selectedMaterialGrade: '304',
      existingFiles: push1.nextFiles,
    });
    expect(pushReimport.updatedCount).toBe(sheetParts.length);
    expect(pushReimport.mergedCount).toBe(0);
    const updatedLeft = pushReimport.nextFiles.find((f) => f.id === leftFile!.id)!;
    expect(updatedLeft.quantity).toBe(leftFile!.quantity);

    // 5. Save quote to SQLite (`data.files`) and verify `findDuplicatePartsForFilesBatch` matches canonicalGeometryHash while separating L vs R!
    await platform.database.execute(
      `INSERT OR IGNORE INTO clients (id, company_name, phone) VALUES ('cli_step', 'Công Ty Tủ Bảng Điện', '0909123456')`,
    );
    const saved = await saveQuote(
      { id: 'cli_step', name: 'Công Ty Tủ Bảng Điện', company: 'Công Ty Tủ Bảng Điện' },
      push1.nextFiles.map((f, idx) => ({
        ...f,
        unitFabricationCost: idx === 0 ? 45000 : leftFile?.id === f.id ? 62000 : 78000,
      })),
    );
    expect(saved.quoteNumber).toMatch(/^Q/);

    // Rename file completely, keep canonicalGeometryHash + chirality = 'left' -> still finds exact 62000 price match (not 78000 right!)
    const renamedProbe = {
      ...leftFile!,
      id: 'probe-left-renamed',
      name: 'Hoan_Toan_Ten_Moi_Khac_Han.dxf',
    };
    const dupeMap = await findDuplicatePartsForFilesBatch([renamedProbe]);
    expect(dupeMap.get('probe-left-renamed')![0].unitPrice).toBe(62000);
  }, 30_000);

  it('renders StepAssemblyInspectorModal BOM classification (sheet auto-checked, L/R badges, hardware/tube/freeform v2 grayed out), live re-unfolds K-Factor, and passes Guest 0-DOM-price-leak end-to-end through PartLibrary -> Summary', async () => {
    const platform = await bootInMemoryWebPlatform();
    setWebGuestLicenseState({ state: 'NotActivated' });

    const asmBytes = new Uint8Array(
      fs.readFileSync(path.join(FIXTURES_DIR, 'assembly_multilevel_lr.step')),
    );
    const asmPath = await platform.files.ingestBinaryFile('assembly_multilevel_lr.step', asmBytes);
    const { manifest: rawManifest, fileSha256 } = await authorizeAndUnfoldStepPath(asmPath, {
      displayFileName: 'assembly_multilevel_lr.step',
    });

    // Inject a synthetic freeform_non_developable deep-drawn body to verify all 5 BOM classifications in UI
    const syntheticFreeform: StepExtractedPartItem = {
      partId: 'part_freeform_dome_v2',
      partName: 'Chom_Cau_Dap_Vuot_3D',
      bomQuantity: 1,
      classification: 'freeform_non_developable',
      unfoldSuccess: false,
      unfoldErrorMessage: 'Doubly curved non-developable surface',
      bbox3DMm: { x: 180, y: 180, z: 65 },
      meta: {
        sourceFormat: 'step_3d',
        sourceStepFileName: 'assembly_multilevel_lr.step',
        stepSolidId: 'part_freeform_dome_v2',
        classification: 'freeform_non_developable',
        detectedThicknessMm: 1.5,
        netAreaMm2: 32000,
        partWeightKg: 0.38,
        chirality: 'symmetric',
        autoRippedSeamCount: 0,
        autoRippedLengthMm: 0,
        countersinkCount: 0,
        formingFeatureCount: 0,
        bendGroups: [],
        effectiveBendStrokes: 0,
        maxBendSpanMm: 0,
        maxRequiredTonnage: 0,
        lockMirrorInNesting: false,
        dfmWarnings: [],
      },
    };

    const testManifest: StepUnfoldManifest = {
      ...rawManifest,
      uniqueParts: [...rawManifest.uniqueParts, syntheticFreeform],
    };

    const authEvents: WebGuestPromptRequest[] = [];
    const unsubAuth = subscribeWebAuthModal((req) => authEvents.push(req));

    try {
      const { container } = render(
        <MemoryRouter initialEntries={['/upload']}>
          <Routes>
            <Route
              path="/upload"
              element={
                <StepAssemblyInspectorModal
                  open={true}
                  stepFilePath={asmPath}
                  displayFileName="assembly_multilevel_lr.step"
                  initialManifest={testManifest}
                  initialAuthorizedSha256={fileSha256}
                  onClose={() => {}}
                />
              }
            />
            <Route path="/library" element={<PartLibrary />} />
            <Route path="/summary" element={<Summary />} />
          </Routes>
        </MemoryRouter>,
      );

      // Verify BOM Tree renders all categories properly
      const modal = await screen.findByTestId('step-assembly-inspector-modal');
      expect(modal).toBeInTheDocument();

      // Sheet-metal parts are checked; non-sheet items (hardware, closed tube, freeform v2) are unchecked & disabled
      for (const part of testManifest.uniqueParts) {
        const row = screen.getByTestId(`step-bom-item-${part.partId}`);
        const checkbox = within(row).getByRole('checkbox') as HTMLInputElement;
        if (
          (part.classification === 'flat_sheet' || part.classification === 'folded_sheet') &&
          part.unfoldSuccess
        ) {
          expect(checkbox.checked).toBe(true);
          expect(checkbox.disabled).toBe(false);
        } else {
          expect(checkbox.checked).toBe(false);
          expect(checkbox.disabled).toBe(true);
        }
      }

      // Verify Left / Right chirality badges & freeform v2 label
      expect(screen.getAllByTestId('step-chirality-badge-left').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByTestId('step-chirality-badge-right').length).toBeGreaterThanOrEqual(1);
      expect(modal.textContent).toMatch(/v2|khuôn dập/i);

      // Verify Guest DXF download button is locked and triggers SaasAuthGate
      const exportBtn = screen.getByTestId('step-inspector-export-dxf-btn');
      fireEvent.click(exportBtn);
      expect(authEvents.some((e) => e.reason === 'export_dxf')).toBe(true);

      // Live re-unfold: switch to K-Factor mode and re-unfold l_bracket_90deg or assembly in place
      const kFactorModeBtn = screen.getByTestId('step-comp-mode-k_factor');
      fireEvent.click(kFactorModeBtn);
      const reunfoldBtn = screen.getByTestId('step-inspector-reunfold-btn');
      await act(async () => {
        fireEvent.click(reunfoldBtn);
      });
      await waitFor(() => {
        expect(screen.getByTestId('step-inspector-push-quote-btn')).not.toBeDisabled();
      });

      // Zero currency/price leakage inside Inspector Modal in Guest mode
      expect(modal.textContent).not.toMatch(/[0-9]\s*(?:₫|VNĐ|VND|\$)/i);

      // Click "Đưa vào Báo giá" -> pushes only sheet-metal parts into quoteStore and navigates to /library!
      const pushBtn = screen.getByTestId('step-inspector-push-quote-btn');
      await act(async () => {
        fireEvent.click(pushBtn);
      });

      await waitFor(() => {
        expect(useQuoteStore.getState().files.length).toBeGreaterThanOrEqual(3);
      });

      const storeFiles = useQuoteStore.getState().files;
      // Non-sheet hardware/tubes/freeform MUST NOT be pushed to quoteStore
      expect(
        storeFiles.every(
          (f) =>
            f.sheetMetalMeta?.classification === 'flat_sheet' ||
            f.sheetMetalMeta?.classification === 'folded_sheet',
        ),
      ).toBe(true);

      // Simulate costs populated after Nesting and verify Guest PartLibrary + Summary leak ZERO real prices in DOM!
      act(() => {
        for (const f of storeFiles) {
          useQuoteStore.getState().updateFile(f.id, {
            bendingCost: 28000,
            unitFabricationCost: 93500,
            totalFabricationCost: 93500 * f.quantity,
          });
        }
        useQuoteStore.getState().setMaterialCostsByType([
          {
            materialGroup: 'Mild Steel',
            grade: 'A36',
            thickness: 2,
            area: 1.5,
            costPerM2: 320000,
            totalCost: 480000,
          },
        ]);
      });

      await waitFor(() => {
        expect(container.textContent).not.toContain('93,500');
        expect(container.textContent).not.toContain('93.500');
        expect(container.textContent).not.toContain('28,000');
        expect(container.textContent).not.toContain('480,000');
      });

      // Also mount Summary directly in Guest mode with those STEP parts and confirm 0 DOM price leakage!
      cleanup();
      const summaryRender = render(
        <MemoryRouter initialEntries={['/summary']}>
          <Summary />
        </MemoryRouter>,
      );
      await waitFor(() => {
        expect(summaryRender.container.textContent?.length ?? 0).toBeGreaterThan(20);
      });
      expect(summaryRender.container.textContent).not.toContain('93,500');
      expect(summaryRender.container.textContent).not.toContain('93.500');
      expect(summaryRender.container.textContent).not.toContain('28,000');
      expect(summaryRender.container.textContent).not.toContain('480,000');
      expect(summaryRender.container.textContent).not.toContain('480.000');
    } finally {
      unsubAuth();
    }
  }, 30_000);

  it('shows 3D .STEP upload button on Tablet/Desktop (>= 768px) and hides it on Mobile (< 768px)', async () => {
    await bootInMemoryWebPlatform();
    setWebGuestLicenseState({ state: 'NotActivated' });

    // 1. Mobile 390px -> hidden
    setResponsiveWidthOverrideForTests(390);
    const { unmount } = render(
      <MemoryRouter initialEntries={['/upload']}>
        <FileUpload />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('upload-mobile-view')).toBeInTheDocument();
    expect(screen.queryByTestId('upload-step-3d-btn')).toBeNull();
    unmount();

    // 2. Tablet 768px -> visible!
    setResponsiveWidthOverrideForTests(768);
    render(
      <MemoryRouter initialEntries={['/upload']}>
        <FileUpload />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('upload-step-3d-btn')).toBeInTheDocument();
  });

  it('prevents mid-modal Guest -> Trial quota bypass on DXF export, live re-unfold, and Push to Quote', async () => {
    const platform = await bootInMemoryWebPlatform();
    setWebGuestLicenseState({ state: 'NotActivated' });

    const bracketBytes = new Uint8Array(
      fs.readFileSync(path.join(FIXTURES_DIR, 'l_bracket_90deg.step')),
    );
    const vfsPath = await platform.files.ingestBinaryFile('l_bracket_90deg.step', bracketBytes);
    const guestRes = await authorizeAndUnfoldStepPath(vfsPath, {
      displayFileName: 'l_bracket_90deg.step',
    });
    expect(guestRes.fileSha256).toMatch(/^[0-9a-f]{64}$/);
    // Guest preview MUST NOT mark quotaAuthorizedSha256!
    expect(guestRes.quotaAuthorizedSha256).toBeNull();

    const saveSpy = vi.spyOn(platform.dialogs, 'saveTextOutput').mockResolvedValue('exported.dxf');

    render(
      <MemoryRouter initialEntries={['/upload']}>
        <Routes>
          <Route
            path="/upload"
            element={
              <StepAssemblyInspectorModal
                open={true}
                stepFilePath={vfsPath}
                displayFileName="l_bracket_90deg.step"
                initialManifest={guestRes.manifest}
                initialAuthorizedSha256={guestRes.fileSha256}
                onClose={() => {}}
              />
            }
          />
          <Route path="/library" element={<PartLibrary />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByTestId('step-assembly-inspector-modal');
    const sheetFillEl = await screen.findByTestId('step-2d-sheet-fill');
    expect(sheetFillEl).toHaveAttribute('fill', '#e8eef5');
    expect(sheetFillEl).toHaveAttribute('fill-rule', 'evenodd');

    // User signs into an EXHAUSTED (3/3) Trial account while StepAssemblyInspectorModal stays open!
    let trialAllowed = false;
    let consumeCalls = 0;
    setSaasJsonTransport(async (endpoint) => {
      if (endpoint === '/saas/usage/consume') {
        consumeCalls++;
        if (!trialAllowed) {
          return {
            status: 429,
            body: JSON.stringify({
              error: 'daily_trial_limit_reached',
              action: 'step_import',
              used: 3,
              limit: 3,
              reset_at_vn: '2026-12-03T00:00:00+07:00',
              zalo_contact_phone: '0377472967',
              daily_usage: {
                date_vn: '2026-12-02',
                quotes_used: 0,
                quotes_limit: 5,
                minicad_used: 0,
                minicad_limit: 5,
                step_imports_used: 3,
                step_imports_limit: 3,
                unlimited: false,
                reset_at_vn: '2026-12-03T00:00:00+07:00',
              },
            }),
          };
        }
        return {
          status: 200,
          body: JSON.stringify({
            ok: true,
            deduplicated: false,
            action: 'step_import',
            used: 2,
            limit: 3,
            unlimited: false,
            reset_at_vn: '2026-12-03T00:00:00+07:00',
            daily_usage: {
              date_vn: '2026-12-02',
              quotes_used: 0,
              quotes_limit: 5,
              minicad_used: 0,
              minicad_limit: 5,
              step_imports_used: 2,
              step_imports_limit: 3,
              unlimited: false,
              reset_at_vn: '2026-12-03T00:00:00+07:00',
            },
          }),
        };
      }
      return { status: 404, body: '{}' };
    });

    act(() => {
      saveStoredSaasSession({
        accessToken: 'tok_trial_exhausted',
        me: makeSaasMe({ status: 'Trial', stepUsed: 3 }),
        fetchedAtMs: Date.now(),
      });
      setWebGuestLicenseState({
        state: 'Trial',
        started_at: 1000,
        trial_end: Math.floor(Date.now() / 1000) + 86400 * 29,
        days_left: 29,
      });
    });

    // 1. Attempting DXF download at 3/3 Trial MUST check server quota and block!
    await act(async () => {
      fireEvent.click(screen.getByTestId('step-inspector-export-dxf-btn'));
    });
    await waitFor(() => expect(consumeCalls).toBe(1));
    expect(saveSpy).not.toHaveBeenCalled();

    // 2. Attempting live re-unfold at 3/3 Trial MUST check server quota and block!
    await act(async () => {
      fireEvent.click(screen.getByTestId('step-inspector-reunfold-btn'));
    });
    await waitFor(() => expect(consumeCalls).toBe(2));

    // 3. Attempting Push to Quote at 3/3 Trial MUST check server quota and block!
    await act(async () => {
      fireEvent.click(screen.getByTestId('step-inspector-push-quote-btn'));
    });
    await waitFor(() => expect(consumeCalls).toBe(3));
    expect(useQuoteStore.getState().files).toHaveLength(0);

    // 4. Now allow Trial slot (e.g. account with 1/3 used) -> DXF export authorizes once, then Push to Quote reuses authorization!
    trialAllowed = true;
    await act(async () => {
      fireEvent.click(screen.getByTestId('step-inspector-export-dxf-btn'));
    });
    await waitFor(() => {
      expect(consumeCalls).toBe(4);
      expect(saveSpy).toHaveBeenCalledTimes(1);
    });

    // Edit BOM quantity cleanly (clear digits with empty string -> type '7') before pushing
    const firstPartId = guestRes.manifest.uniqueParts[0].partId;
    const qtyInput = screen.getByLabelText(
      `${guestRes.manifest.uniqueParts[0].partName} quantity`,
    ) as HTMLInputElement;
    fireEvent.change(qtyInput, { target: { value: '' } });
    expect(qtyInput.value).toBe('');
    fireEvent.change(qtyInput, { target: { value: '7' } });
    fireEvent.blur(qtyInput);
    expect(qtyInput.value).toBe('7');
    expect(firstPartId).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByTestId('step-inspector-push-quote-btn'));
    });
    // Reused authorizedSha -> 0 extra /saas/usage/consume calls!
    expect(consumeCalls).toBe(4);
    await waitFor(() => {
      expect(useQuoteStore.getState().files).toHaveLength(1);
    });
    expect(useQuoteStore.getState().files[0].quantity).toBe(7);
  }, 30_000);

  it('processes multiple dropped .step files sequentially through stepQueue without dropping remaining files on Push to Quote', async () => {
    await bootInMemoryWebPlatform();
    setWebGuestLicenseState({ state: 'NotActivated' });
    setResponsiveWidthOverrideForTests(1440);

    const step1Bytes = fs.readFileSync(path.join(FIXTURES_DIR, 'l_bracket_90deg.step'));
    const step2Bytes = fs.readFileSync(path.join(FIXTURES_DIR, 'closed_box_autorip.step'));
    const file1 = new File([step1Bytes], 'l_bracket_90deg.step', { type: 'application/step' });
    const file2 = new File([step2Bytes], 'closed_box_autorip.step', { type: 'application/step' });

    render(
      <MemoryRouter initialEntries={['/upload']}>
        <Routes>
          <Route path="/upload" element={<FileUpload />} />
          <Route path="/library" element={<PartLibrary />} />
        </Routes>
      </MemoryRouter>,
    );

    const dropZone = screen.getByTestId('upload-drop-container');
    await act(async () => {
      fireEvent.drop(dropZone, {
        dataTransfer: { files: [file1, file2] },
      });
    });

    // 1st file opens with queue badge "Tệp 1/2"
    await waitFor(() => {
      expect(screen.getByTestId('step-inspector-queue-badge').textContent).toContain('1/2');
      expect(screen.getByTestId('step-inspector-push-quote-btn')).not.toBeDisabled();
    });

    // Push 1st file -> advances directly to 2nd file ("Tệp 2/2") instead of prematurely unmounting to /library!
    await act(async () => {
      fireEvent.click(screen.getByTestId('step-inspector-push-quote-btn'));
    });

    await waitFor(() => {
      expect(useQuoteStore.getState().files).toHaveLength(1);
      expect(screen.getByTestId('step-inspector-queue-badge').textContent).toContain('2/2');
      expect(screen.getByTestId('step-inspector-push-quote-btn')).not.toBeDisabled();
    });

    // Push 2nd (final) file -> adds 2nd file's part and navigates to /library!
    await act(async () => {
      fireEvent.click(screen.getByTestId('step-inspector-push-quote-btn'));
    });

    await waitFor(() => {
      expect(useQuoteStore.getState().files).toHaveLength(2);
    });
  }, 30_000);

  it('keeps cleanCutDxfPath & excludes BEND*/COUNTERSINK_MARK/FORMING_MARK from CAM Nesting DXF export, preserves 4 orientations on plain countersinks, updates PBR highlight in-place, and skips .step/.glb in CloudSync', async () => {
    const platform = await bootInMemoryWebPlatform();
    setWebGuestLicenseState({
      state: 'Active',
      license_key: 'SCQ-PRO-0001',
      plan: 'subscription_1y',
      lease_exp: 9999999999,
      license_exp: 9999999999,
      next_verify_due_at: 9999999999,
    });

    // 1. Unfold countersink STEP part (`hasDirectionalSurface = false` vs `true`)
    const cskBytes = new Uint8Array(
      fs.readFileSync(path.join(FIXTURES_DIR, 'countersink_min_d.step')),
    );
    const cskPath = await platform.files.ingestBinaryFile('countersink_min_d.step', cskBytes);
    const { manifest: plainCskManifest } = await authorizeAndUnfoldStepPath(cskPath, {
      displayFileName: 'countersink_min_d.step',
      hasDirectionalSurface: false,
    });
    const { manifest: grainCskManifest } = await authorizeAndUnfoldStepPath(cskPath, {
      displayFileName: 'countersink_min_d_grain.step',
      hasDirectionalSurface: true,
    });

    const plainMerged = await buildAndMergeStepPartsIntoQuote({
      manifest: plainCskManifest,
      selectedPartQuantities: new Map([[plainCskManifest.uniqueParts[0].partId, 1]]),
      hasDirectionalSurface: false,
      existingFiles: [],
    });
    const grainMerged = await buildAndMergeStepPartsIntoQuote({
      manifest: grainCskManifest,
      selectedPartQuantities: new Map([[grainCskManifest.uniqueParts[0].partId, 1]]),
      hasDirectionalSurface: true,
      existingFiles: [],
    });

    expect(plainMerged.nextFiles[0].sheetMetalMeta?.cleanCutDxfPath).toBeTruthy();
    expect(plainMerged.nextFiles[0].sheetMetalMeta?.hasDirectionalGrain).toBe(false);
    expect(grainMerged.nextFiles[0].sheetMetalMeta?.hasDirectionalGrain).toBe(true);

    // Spy on runNestingIntegrated JSON payload to verify plain countersinks retain 4 orientations [0, 90, 180, 270],
    // while true directional grain locks to [0, 180]!
    const capturedNestPayloads: Array<{ items: Array<{ allowed_orientations: number[] }> }> = [];
    const realRunNesting = platform.compute.runNestingIntegrated.bind(platform.compute);
    vi.spyOn(platform.compute, 'runNestingIntegrated').mockImplementation(
      async <TIn extends Record<string, unknown>, TOut>(req: TIn): Promise<TOut> => {
        capturedNestPayloads.push(JSON.parse(String(req.json_input)));
        return realRunNesting<TIn, TOut>(req);
      },
    );

    // Plain countersink part nests cleanly and exports ONLY Layer 0 (outer loop + min D holes R=2.6 & R=3.0, ZERO outer Ø10/Ø12 countersink cones!)
    const nestPlain = await runNestingWorkflow(plainMerged.nextFiles, 500, 5, 2, 'quick', 1000);
    expect(nestPlain.success).toBe(true);
    const nestGrain = await runNestingWorkflow(grainMerged.nextFiles, 500, 5, 2, 'quick', 1000);
    expect(nestGrain.success).toBe(true);
    expect(capturedNestPayloads[0].items[0].allowed_orientations).toEqual([0, 90, 180, 270]);
    expect(capturedNestPayloads[1].items[0].allowed_orientations).toEqual([0, 180]);

    const sources = resolveItemSources(nestPlain.data!, plainMerged.nextFiles);
    expect(sources[0].cleanCutDxfPath).toBe(plainMerged.nextFiles[0].sheetMetalMeta?.cleanCutDxfPath);
    const { geometryMap, fallbackCentroids } = await loadNestingPartGeometryCache(sources);
    const builtCam = buildNestingSheetDxf(
      {
        sheetName: 'CSK_CAM_Test',
        sheetWidth: 1000,
        sheetHeight: 500,
        widthUsed: nestPlain.data!.stripWidth,
        placements: nestPlain.data!.placements,
      },
      geometryMap,
      { ...fallbackCentroids, ...(nestPlain.data!.itemCentroids || {}) },
    );
    // Only the 2 min-D inner circles (R=2.6 mm & R=3.0 mm) must exist on CUT_INNER; outer R=5.0/6.0 countersink cones MUST NOT be cut!
    const innerCircles = builtCam.entities.filter(
      (e) => e.layer === 'CUT_INNER' && e.type === 'CIRCLE',
    ) as Array<{ type: 'CIRCLE'; radius: number }>;
    expect(innerCircles).toHaveLength(2);
    expect(innerCircles.some((c) => Math.abs(c.radius - 2.6) < 0.05)).toBe(true);
    expect(innerCircles.some((c) => Math.abs(c.radius - 3.0) < 0.05)).toBe(true);
    expect(innerCircles.some((c) => c.radius > 4.0)).toBe(false);

    // Even if an edited DXF has CONTINUOUS / ByLayer entities on BEND_UP, COUNTERSINK_MARK, FORMING_MARK, they MUST be stripped!
    const syntheticByLayerDxf = [
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1',
      '10', '0', '20', '0', '10', '100', '20', '0', '10', '100', '20', '50', '10', '0', '20', '50',
      '0', 'LINE', '8', 'BEND_UP', '10', '50', '20', '0', '11', '50', '21', '50',
      '0', 'CIRCLE', '8', 'COUNTERSINK_MARK', '10', '25', '20', '25', '40', '8',
      '0', 'LWPOLYLINE', '8', 'FORMING_MARK', '90', '3', '70', '1',
      '10', '60', '20', '10', '10', '80', '20', '10', '10', '70', '20', '30',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');
    const extracted = extractRawPartEntitiesFromDxfContent(syntheticByLayerDxf);
    expect(extracted).toHaveLength(1);
    expect(extracted[0].role).toBe('outer');

    // 2. Verify in-place PBR highlight toggle mutates materials without recreating geometries
    const grp = new THREE.Group();
    const bendMesh = new THREE.Mesh(
      new THREE.BoxGeometry(10, 10, 2),
      new THREE.MeshStandardMaterial({ name: 'BEND_ZONE' }),
    );
    grp.add(bendMesh);
    const styled = applyStepPbrMaterialsToObject3D(grp, true);
    expect(styled.materials.bendMat.color.getHexString()).toBe('f59e0b');
    updateStepPbrHighlightMode(styled.materials, false);
    expect(styled.materials.bendMat.color.getHexString()).toBe('aebbd0');
    updateStepPbrHighlightMode(styled.materials, true);
    expect(styled.materials.bendMat.color.getHexString()).toBe('f59e0b');
    styled.disposables.forEach((d) => d.dispose());

    // Verify Light Engineering Studio 2D layer stroke palette (UI display only; DXF ACI unchanged)
    expect(resolveLayerVisuals('0').stroke).toBe('#0f172a');
    expect(resolveLayerVisuals('BEND_UP').stroke).toBe('#d97706');
    expect(resolveLayerVisuals('BEND_DOWN').stroke).toBe('#15803d');
    expect(resolveLayerVisuals('BEND_NOTE').stroke).toBe('#0284c7');
    expect(resolveLayerVisuals('COUNTERSINK_MARK').stroke).toBe('#db2777');
    expect(resolveLayerVisuals('FORMING_MARK').stroke).toBe('#2563eb');

    // 3. Verify 55 MB `.step` (> 50 MB R2/D1 limit) & `.glb` entries in VFS are excluded from CloudSync uploads
    const fake55MbStep = new Uint8Array(1024); // path-based filter check without wasting test RAM
    await platform.files.putSilentEntry?.('vfs://temp-step/' + '9'.repeat(64) + '/huge_55mb.step', fake55MbStep);
    await platform.files.ingestBinaryFile('raw_assembly.step', fake55MbStep);
    await platform.files.putSilentEntry?.('vfs://temp-step/' + '8'.repeat(64) + '/part.preview.glb', fake55MbStep);
    const storedEntries = await (platform.files as unknown as { listStoredEntries(): Promise<Array<{ path: string }>> }).listStoredEntries();
    expect(storedEntries.some((e) => e.path.endsWith('.step'))).toBe(true);
    expect(storedEntries.some((e) => e.path.endsWith('.glb'))).toBe(true);

    const uploadedContentTypes: string[] = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/saas/workspace/files/')) {
        uploadedContentTypes.push(String((init?.headers as Record<string, string>)?.['Content-Type'] || ''));
        return new Response(
          JSON.stringify({ ok: true, sha256: 'x', size_bytes: 100, deduplicated: false, storage_used_bytes: 100 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/saas/workspace/db')) {
        return new Response(
          JSON.stringify({
            db_revision: 2,
            db_sha256: 'a'.repeat(64),
            db_size_bytes: 1024,
            storage_used_bytes: 2048,
            updated_at: Math.floor(Date.now() / 1000),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return origFetch(input, init);
    }) as typeof fetch;

    try {
      saveStoredSaasSession({
        accessToken: 'tok_sync_test',
        me: makeSaasMe({ status: 'Active', unlimited: true }),
        fetchedAtMs: Date.now(),
      });
      const syncMgr = getWebCloudSyncManager()!;
      await syncMgr.syncNow();
      expect(syncMgr.getState().status).toBe('synced');
      // Every uploaded workspace file MUST be application/dxf (ZERO application/octet-stream .step or .glb!)
      expect(uploadedContentTypes.length).toBeGreaterThan(0);
      expect(uploadedContentTypes.every((ct) => ct === 'application/dxf')).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  }, 30_000);
});
