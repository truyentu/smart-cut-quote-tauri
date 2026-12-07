import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import JSZip from 'jszip';
import DxfParser from 'dxf-parser';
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

import { useI18n } from '../i18n';
import {
  resetPlatformForTests,
  setAppPlatformForTests,
  setPlatformModeForTests,
} from '../platform';
import { createWebPlatform } from '../platform/web/WebPlatform';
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
  authorizeAndUnfoldStepPath,
  buildAndMergeStepPartsIntoQuote,
  exportStepPartDxfWithGuard,
  resetAuthorizedStepShaCacheForTests,
} from '../services/stepUnfoldService';
import { buildZipArchive, extractZipArchive } from '../utils/zipArchive';
import {
  buildStandardizedPartDxfFileName,
  exportPartLibraryDxfZipWithGuard,
  exportPartLibrarySingleDxfWithGuard,
  exportStepAssemblyZipWithGuard,
  normalizeRawDxfToVariant,
  verifyCypCutDxfStructure,
} from '../services/cypcutDxfZipExportService';
import {
  exportActiveNestingSheetToDxf,
  exportAllNestingSheetsToFolder,
  exportCompositeNestingToDxf,
} from '../services/nestingDxfExportService';
import {
  generateAndSaveJobSheetPdf,
  generateJobSheetPdfBytes,
} from '../services/jobSheetPdfService';
import { processAndSplitDxfFiles } from '../services/dxfPartSplitterService';
import StepAssemblyInspectorModal from '../components/StepInspector/StepAssemblyInspectorModal';
import PartLibrary from '../pages/PartLibrary';
import { useQuoteStore } from '../stores/quoteStore';
import type { DxfFile, NestingResult } from '../types/quote';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const FIXTURES_DIR = path.join(REPO_ROOT, 'step-unfold-engine', 'tests', 'fixtures');
const SQL_WASM_PATH = path.resolve(__dirname, '../../public/wasm/sql-wasm.wasm');
const DEBUG_PDF_DIR = path.resolve(REPO_ROOT, 'debug_output', 'milestone4-pdf-cards');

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
  userId?: string;
  status?: 'Active' | 'Trial' | 'PendingZalo';
  stepUsed?: number;
  unlimited?: boolean;
}): SaasMeResponse {
  const nowSec = Math.floor(Date.now() / 1000);
  const status = overrides?.status ?? 'Trial';
  const unlimited = overrides?.unlimited ?? status === 'Active';
  return {
    user: {
      id: overrides?.userId ?? 'usr_step_m4',
      email: null,
      company_name: 'Xưởng Gia Công Kim Loại Tấm Đại Phát',
      phone: '0912345678',
      phone_e164: '+84912345678',
      phone_display: '0912345678',
      lead_status: status === 'PendingZalo' ? 'pending_zalo' : 'trial_active',
    },
    license: {
      key: 'SCQ-WEB-M4-0001',
      plan: status === 'Active' ? 'subscription_1y' : status === 'PendingZalo' ? 'trial_pending' : 'trial_30d',
      status,
      issued_at: nowSec - 3600,
      expires_at: status === 'PendingZalo' ? nowSec : nowSec + 29 * 86400,
      days_left: status === 'PendingZalo' ? 0 : 29,
      revoked: false,
    },
    verification: {
      status: status === 'PendingZalo' ? 'pending_zalo' : 'verified',
      zalo_verify_code: 'SC-M499',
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
      id: 'ws_step_m4',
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

describe('Milestone 4 — CypCut DXF Single & Batch ZIP Export + Workshop Job Sheet PDF Bending Instruction Cards', () => {
  beforeEach(() => {
    localStorage.clear();
    useQuoteStore.getState().resetQuote();
    useI18n.getState().setLanguage('vi');
    resetWebGuestModeForTests();
    resetAuthorizedStepShaCacheForTests();
    setResponsiveWidthOverrideForTests(1440);
    setSaasJsonTransport(null);
  });

  afterEach(() => {
    cleanup();
    setSaasJsonTransport(null);
    setResponsiveWidthOverrideForTests(null);
    resetAuthorizedStepShaCacheForTests();
    resetWebGuestModeForTests();
    resetPlatformForTests();
  });

  it('packs and extracts UTF-8 Vietnamese filenames, deduplicates collisions, detects CRC-32 tampering, and passes third-party JSZip interoperability', async () => {
    const dxfSampleA =
      '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1021\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n8\n0\n10\n50\n20\n50\n40\n12.5\n0\nENDSEC\n0\nEOF\n';
    const dxfSampleB = '';

    const zipBytes = await buildZipArchive([
      {
        fileName: 'P1_Vách_Đỡ_Trái_2mm_Inox304_SL4_VeTrai_L_CypCut.dxf',
        content: dxfSampleA,
      },
      {
        fileName: 'P1_Vách_Đỡ_Trái_2mm_Inox304_SL4_VeTrai_L_CypCut.dxf',
        content: dxfSampleB,
      },
    ]);

    expect(zipBytes.byteLength).toBeGreaterThan(100);
    expect(zipBytes[0]).toBe(0x50); // 'P'
    expect(zipBytes[1]).toBe(0x4b); // 'K'

    const extracted = await extractZipArchive(zipBytes);
    expect(extracted).toHaveLength(2);
    expect(extracted[0].fileName).toBe('P1_Vách_Đỡ_Trái_2mm_Inox304_SL4_VeTrai_L_CypCut.dxf');
    expect(extracted[0].text()).toBe(dxfSampleA);
    expect(extracted[1].fileName).toBe('P1_Vách_Đỡ_Trái_2mm_Inox304_SL4_VeTrai_L_CypCut_2.dxf');
    expect(extracted[1].text()).toBe('');

    // Independent third-party verification via JSZip
    const jszip = await JSZip.loadAsync(zipBytes);
    const jszipNames = Object.keys(jszip.files);
    expect(jszipNames).toEqual([
      'P1_Vách_Đỡ_Trái_2mm_Inox304_SL4_VeTrai_L_CypCut.dxf',
      'P1_Vách_Đỡ_Trái_2mm_Inox304_SL4_VeTrai_L_CypCut_2.dxf',
    ]);
    const contentViaJsZip = await jszip.file(jszipNames[0])!.async('string');
    expect(contentViaJsZip).toBe(dxfSampleA);

    // Corrupting payload or CRC-32 in Central Directory MUST be rejected by extractZipArchive
    const tampered = new Uint8Array(zipBytes);
    const eocdPos = tampered.byteLength - 22;
    const cdOffset = new DataView(tampered.buffer).getUint32(eocdPos + 16, true);
    tampered[cdOffset + 16] ^= 0xff; // Flip CRC-32 byte
    await expect(extractZipArchive(tampered)).rejects.toThrow(/CRC-32/i);

    // Also verify LWPOLYLINE bulge (`42`) preservation on curved/slotted 2D DXFs
    const bulgedSlotDxf = [
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LWPOLYLINE', '8', '0', '90', '2', '70', '1',
      '10', '10', '20', '0', '42', '1.0',
      '10', '10', '20', '20', '42', '1.0',
      '0', 'ENDSEC', '0', 'EOF', '',
    ].join('\n');
    const normalizedSlot = normalizeRawDxfToVariant(bulgedSlotDxf, 'clean_cut_only');
    expect(verifyCypCutDxfStructure(normalizedSlot, 'clean_cut_only').valid).toBe(true);
    const parsedSlot = new DxfParser().parseSync(normalizedSlot)!;
    const slotEnt: any = parsedSlot.entities[0];
    expect(slotEnt.vertices[0].bulge).toBeCloseTo(1.0, 5);
    expect(slotEnt.vertices[1].bulge).toBeCloseTo(1.0, 5);
  });

  it(
    'builds standardized filenames, strips fallback CleanCut single DXFs, backfills merged STEP metadata, and verifies 6-layer CypCut vs pure Layer-0 ZIPs (L/R + Countersink min D + Bead/Louver)',
    async () => {
      const platform = await bootInMemoryWebPlatform();
      saveStoredSaasSession({
        accessToken: 'tok_active_zip',
        me: makeSaasMe({ status: 'Active', unlimited: true }),
        fetchedAtMs: Date.now(),
      });
      setWebGuestLicenseState({
        state: 'Active',
        license_key: 'SCQ-PRO-M4',
        plan: 'subscription_1y',
        lease_exp: Math.floor(Date.now() / 1000) + 86400 * 300,
        license_exp: Math.floor(Date.now() / 1000) + 86400 * 300,
        next_verify_due_at: Math.floor(Date.now() / 1000) + 300,
      });

      const stdName = buildStandardizedPartDxfFileName({
        partCode: 'P1',
        partName: 'Tai_Bắt_Vách_VeTrai_L.dxf',
        thicknessMm: 2,
        materialGroup: 'Stainless Steel',
        materialGrade: '304',
        quantity: 6,
        chirality: 'left',
        variant: 'cypcut_annotated',
      });
      expect(stdName).toBe('P1_Tai_Bắt_Vách_2mm_StainlessSteel_304_SL6_VeTrai_L_CypCut.dxf');
      expect(stdName.match(/VeTrai_L/g)).toHaveLength(1);

      const lrPath = await platform.files.ingestBinaryFile(
        'assembly_multilevel_lr.step',
        new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, 'assembly_multilevel_lr.step'))),
      );
      const cskPath = await platform.files.ingestBinaryFile(
        'countersink_min_d.step',
        new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, 'countersink_min_d.step'))),
      );
      const beadPath = await platform.files.ingestBinaryFile(
        'bead_and_louver.step',
        new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, 'bead_and_louver.step'))),
      );

      const lrRes = await authorizeAndUnfoldStepPath(lrPath);
      const cskRes = await authorizeAndUnfoldStepPath(cskPath);
      const beadRes = await authorizeAndUnfoldStepPath(beadPath);

      let capturedZipBytes: Uint8Array | null = null;
      let capturedZipName = '';
      vi.spyOn(platform.dialogs, 'saveBinaryOutput').mockImplementation(async (opts) => {
        capturedZipBytes = new Uint8Array(opts.data);
        capturedZipName = opts.defaultFileName;
        return opts.defaultFileName;
      });

      let capturedSingleDxf = '';
      let capturedSingleName = '';
      vi.spyOn(platform.dialogs, 'saveTextOutput').mockImplementation(async (opts) => {
        capturedSingleDxf = opts.content;
        capturedSingleName = opts.defaultFileName;
        return opts.defaultFileName;
      });

      // Verify single-part CleanCut fallback when `cleanCutDxfPath` is absent -> strips non-Layer-0 entities!
      const bentSample = lrRes.manifest.uniqueParts.find(
        (p) => p.unfoldSuccess && p.meta.effectiveBendStrokes > 0,
      )!;
      const fallbackSingleRes = await exportStepPartDxfWithGuard(
        { ...bentSample, cleanCutDxfPath: undefined },
        'clean_cut_only',
        {
          stepFilePath: lrPath,
          fileSha256: lrRes.fileSha256,
          alreadyAuthorizedSha256: lrRes.quotaAuthorizedSha256,
        },
        {
          partCode: 'P1',
          materialGroup: 'Mild Steel',
          materialGrade: 'CT3',
          quantity: 4,
        },
      );
      expect(fallbackSingleRes.exported).toBe(true);
      expect(capturedSingleName).toContain('_CleanCut.dxf');
      const fallbackCheck = verifyCypCutDxfStructure(capturedSingleDxf, 'clean_cut_only');
      expect(fallbackCheck.valid, fallbackCheck.errors.join('; ')).toBe(true);
      expect(fallbackCheck.nonLayer0EntityCount).toBe(0);
      expect(fallbackCheck.nonLayer0TableCount).toBe(0);

      // A. Export ZIP from StepAssemblyInspectorModal workflow in CypCut 6-Layer mode
      const sheetPartsLr = lrRes.manifest.uniqueParts.filter(
        (p) => (p.classification === 'flat_sheet' || p.classification === 'folded_sheet') && p.unfoldSuccess,
      );
      const qtyMap = new Map(sheetPartsLr.map((p) => [p.partId, p.bomQuantity]));
      const zipExportCyp = await exportStepAssemblyZipWithGuard({
        manifest: lrRes.manifest,
        selectedPartQuantities: qtyMap,
        variant: 'cypcut_annotated',
        materialGroup: 'Stainless Steel',
        materialGrade: '304',
        quotaContext: {
          stepFilePath: lrPath,
          fileSha256: lrRes.fileSha256,
          alreadyAuthorizedSha256: lrRes.quotaAuthorizedSha256,
        },
      });
      expect(zipExportCyp.exported).toBe(true);
      expect(zipExportCyp.fileCount).toBe(sheetPartsLr.length);
      expect(capturedZipName).toMatch(/\.zip$/i);
      expect(capturedZipBytes).not.toBeNull();

      const unpackedCyp = await extractZipArchive(capturedZipBytes!);
      expect(unpackedCyp).toHaveLength(sheetPartsLr.length);
      expect(unpackedCyp.some((e) => e.fileName.includes('_VeTrai_L_CypCut.dxf'))).toBe(true);
      expect(unpackedCyp.some((e) => e.fileName.includes('_VePhai_R_CypCut.dxf'))).toBe(true);
      for (const entry of unpackedCyp) {
        const check = verifyCypCutDxfStructure(entry.text(), 'cypcut_annotated');
        expect(check.valid, `${entry.fileName}: ${check.errors.join('; ')}`).toBe(true);
        expect(check.layer0ClosedLoopCount).toBeGreaterThanOrEqual(1);
        expect(check.openUnintendedCutLoopCount).toBe(0);
      }

      // B. Merge LR + Countersink + Bead into Quote (verifying bbox3DMm & sourceStepSha256 saved + backfilled on merge!)
      let mergedFiles: DxfFile[] = [];
      for (const r of [lrRes, cskRes, beadRes]) {
        const qm = new Map(
          r.manifest.uniqueParts
            .filter((p) => (p.classification === 'flat_sheet' || p.classification === 'folded_sheet') && p.unfoldSuccess)
            .map((p) => [p.partId, p.bomQuantity]),
        );
        const merged = await buildAndMergeStepPartsIntoQuote({
          manifest: r.manifest,
          selectedPartQuantities: qm,
          selectedMaterialGroup: 'Mild Steel',
          selectedMaterialGrade: 'CT3',
          existingFiles: mergedFiles,
          fileSha256: r.fileSha256,
        });
        mergedFiles = merged.nextFiles;
      }

      // Simulate a legacy saved STEP entry missing `bbox3DMm` & `sourceStepSha256`, then merge identical geometry from another assembly
      const legacyFiles = mergedFiles.map((f, idx) =>
        idx === 0 && f.sheetMetalMeta
          ? {
              ...f,
              sheetMetalMeta: {
                ...f.sheetMetalMeta,
                sourceStepFileName: 'legacy_old_assembly.step',
                stepSolidId: 'legacy_solid_0',
                bbox3DMm: undefined,
                sourceStepSha256: undefined,
              },
            }
          : f,
      );
      const backfilled = await buildAndMergeStepPartsIntoQuote({
        manifest: lrRes.manifest,
        selectedPartQuantities: qtyMap,
        selectedMaterialGroup: 'Mild Steel',
        selectedMaterialGrade: 'CT3',
        existingFiles: legacyFiles,
        fileSha256: lrRes.fileSha256,
      });
      expect(backfilled.mergedCount).toBeGreaterThanOrEqual(1);
      mergedFiles = backfilled.nextFiles;

      for (const f of mergedFiles) {
        expect(f.sheetMetalMeta?.bbox3DMm).toBeDefined();
        expect(f.sheetMetalMeta!.bbox3DMm!.x).toBeGreaterThan(0);
        expect(f.sheetMetalMeta!.bbox3DMm!.y).toBeGreaterThan(0);
        expect(f.sheetMetalMeta!.bbox3DMm!.z).toBeGreaterThan(0);
        expect(f.sheetMetalMeta?.sourceStepSha256).toMatch(/^[0-9a-f]{64}$/);
      }

      // Verify PartLibrary single-part DXF export in both CypCut & CleanCut modes
      const cskPartInLib = mergedFiles.find((f) => (f.sheetMetalMeta?.countersinkCount ?? 0) > 0)!;
      const singleLibCyp = await exportPartLibrarySingleDxfWithGuard({
        file: cskPartInLib,
        variant: 'cypcut_annotated',
        partCode: 'P4',
      });
      expect(singleLibCyp.exported).toBe(true);
      expect(capturedSingleName).toMatch(/^P4_.*_CypCut\.dxf$/);
      expect(verifyCypCutDxfStructure(capturedSingleDxf, 'cypcut_annotated').valid).toBe(true);

      const singleLibClean = await exportPartLibrarySingleDxfWithGuard({
        file: cskPartInLib,
        variant: 'clean_cut_only',
        partCode: 'P4',
      });
      expect(singleLibClean.exported).toBe(true);
      expect(capturedSingleName).toMatch(/^P4_.*_CleanCut\.dxf$/);
      const singleCleanCheck = verifyCypCutDxfStructure(capturedSingleDxf, 'clean_cut_only');
      expect(singleCleanCheck.valid).toBe(true);
      expect(singleCleanCheck.nonLayer0EntityCount).toBe(0);

      // Export PartLibrary ZIP in CypCut 6-Layer mode -> verify CSK min D & FORMING_MARK & BEND_UP/DOWN/NOTE
      const libCypZip = await exportPartLibraryDxfZipWithGuard({
        files: mergedFiles,
        variant: 'cypcut_annotated',
        quoteNumber: 'BG-101',
      });
      expect(libCypZip.exported).toBe(true);
      const libCypEntries = await extractZipArchive(capturedZipBytes!);
      expect(libCypEntries).toHaveLength(mergedFiles.length);

      const parser = new DxfParser();
      let sawBendUpOrDown = false;
      let sawBendNote = false;
      let sawCskMinD = false;
      let sawFormingMark = false;

      for (const entry of libCypEntries) {
        const dxfText = entry.text();
        const check = verifyCypCutDxfStructure(dxfText, 'cypcut_annotated');
        expect(check.valid, `${entry.fileName}: ${check.errors.join('; ')}`).toBe(true);
        const parsed = parser.parseSync(dxfText)!;
        const entities: any[] = parsed.entities || [];
        if (entities.some((e) => e.layer === 'BEND_UP' || e.layer === 'BEND_DOWN')) {
          sawBendUpOrDown = true;
        }
        if (entities.some((e) => e.layer === 'BEND_NOTE' && e.type === 'TEXT')) {
          sawBendNote = true;
        }
        if (entities.some((e) => e.layer === 'FORMING_MARK')) {
          sawFormingMark = true;
        }
        const cskCircles = entities.filter((e) => e.layer === 'COUNTERSINK_MARK' && e.type === 'CIRCLE');
        if (cskCircles.length > 0) {
          const layer0Circles = entities.filter((e) => (e.layer || '0') === '0' && e.type === 'CIRCLE');
          for (const csk of cskCircles) {
            const concentricCut = layer0Circles.find(
              (c0) => Math.hypot(c0.center.x - csk.center.x, c0.center.y - csk.center.y) < 0.2,
            );
            expect(concentricCut).toBeDefined();
            expect(concentricCut!.radius).toBeLessThan(csk.radius - 0.1);
            sawCskMinD = true;
          }
        }
      }
      expect(sawBendUpOrDown).toBe(true);
      expect(sawBendNote).toBe(true);
      expect(sawCskMinD).toBe(true);
      expect(sawFormingMark).toBe(true);

      // C. Export PartLibrary ZIP in 'clean_cut_only' mode -> strictly pure Layer 0 ONLY!
      const libCleanZip = await exportPartLibraryDxfZipWithGuard({
        files: mergedFiles,
        variant: 'clean_cut_only',
        quoteNumber: 'BG-101',
      });
      expect(libCleanZip.exported).toBe(true);
      const libCleanEntries = await extractZipArchive(capturedZipBytes!);
      expect(libCleanEntries).toHaveLength(mergedFiles.length);
      for (const entry of libCleanEntries) {
        expect(entry.fileName).toContain('_CleanCut.dxf');
        const check = verifyCypCutDxfStructure(entry.text(), 'clean_cut_only');
        expect(check.valid, `${entry.fileName}: ${check.errors.join('; ')}`).toBe(true);
        expect(check.nonLayer0EntityCount).toBe(0);
        expect(check.nonLayer0TableCount).toBe(0);
        expect(check.openUnintendedCutLoopCount).toBe(0);
      }
    },
    30_000,
  );

  it(
    'enforces closed-loop commercial guards across Inspector, PartLibrary (single & ZIP), and Nesting DXF exports: locks Guest/PendingZalo, blocks mid-session Guest->Trial 4th-file bypass, and opens Tauri/Active',
    async () => {
      const platform = await bootInMemoryWebPlatform();
      const authEvents: WebGuestPromptRequest[] = [];
      const unsubAuth = subscribeWebAuthModal((req) => authEvents.push(req));
      const saveBinSpy = vi.spyOn(platform.dialogs, 'saveBinaryOutput').mockResolvedValue('out.zip');
      const saveTxtSpy = vi.spyOn(platform.dialogs, 'saveTextOutput').mockResolvedValue('out.dxf');

      try {
        // 1. Guest mode: Unfold 4 distinct <= 15MB STEP files (allowed for preview & nesting, 0 quota consumed)
        setWebGuestLicenseState({ state: 'NotActivated' });
        const stepFixtureNames = [
          'l_bracket_30deg.step',
          'l_bracket_45deg.step',
          'l_bracket_90deg.step',
          'l_bracket_135deg.step',
        ];
        let guestFilesInLibrary: DxfFile[] = [];
        const guestUnfolds = [];

        for (const fname of stepFixtureNames) {
          const vfsPath = await platform.files.ingestBinaryFile(
            fname,
            new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, fname))),
          );
          const res = await authorizeAndUnfoldStepPath(vfsPath, { displayFileName: fname });
          expect(res.quotaAuthorizedSha256).toBeNull();
          guestUnfolds.push({ vfsPath, res });

          const qm = new Map(
            res.manifest.uniqueParts
              .filter((p) => p.unfoldSuccess)
              .map((p) => [p.partId, 2]),
          );
          const merged = await buildAndMergeStepPartsIntoQuote({
            manifest: res.manifest,
            selectedPartQuantities: qm,
            selectedMaterialGroup: 'Mild Steel',
            selectedMaterialGrade: 'CT3',
            existingFiles: guestFilesInLibrary,
            fileSha256: res.fileSha256,
          });
          guestFilesInLibrary = merged.nextFiles;
        }
        expect(guestFilesInLibrary).toHaveLength(4);
        useQuoteStore.getState().replaceFilesAndResetCalculations(guestFilesInLibrary, new Map());

        // Guest mode: Inspector ZIP, PartLibrary single DXF, and PartLibrary ZIP are ALL locked -> open SaasAuthGate
        authEvents.length = 0;
        const guestInspZip = await exportStepAssemblyZipWithGuard({
          manifest: guestUnfolds[0].res.manifest,
          selectedPartQuantities: new Map([[guestUnfolds[0].res.manifest.uniqueParts[0].partId, 1]]),
          variant: 'cypcut_annotated',
        });
        expect(guestInspZip.blockedByGuest).toBe(true);
        expect(guestInspZip.exported).toBe(false);
        expect(saveBinSpy).not.toHaveBeenCalled();
        expect(authEvents.some((e) => e.reason === 'export_dxf')).toBe(true);

        authEvents.length = 0;
        const guestSingleLib = await exportPartLibrarySingleDxfWithGuard({
          file: guestFilesInLibrary[0],
          variant: 'cypcut_annotated',
          partCode: 'P1',
        });
        expect(guestSingleLib.blockedByGuest).toBe(true);
        expect(guestSingleLib.exported).toBe(false);
        expect(saveTxtSpy).not.toHaveBeenCalled();
        expect(authEvents.some((e) => e.reason === 'export_dxf')).toBe(true);

        authEvents.length = 0;
        const guestLibZip = await exportPartLibraryDxfZipWithGuard({
          files: guestFilesInLibrary,
          variant: 'cypcut_annotated',
        });
        expect(guestLibZip.blockedByGuest).toBe(true);
        expect(guestLibZip.exported).toBe(false);
        expect(saveBinSpy).not.toHaveBeenCalled();
        expect(authEvents.some((e) => e.reason === 'export_dxf')).toBe(true);

        // 2. PendingZalo mode: ALSO strictly locked -> opens SaasAuthGate
        saveStoredSaasSession({
          accessToken: 'tok_pending_m4',
          me: makeSaasMe({ status: 'PendingZalo' }),
          fetchedAtMs: Date.now(),
        });
        setWebGuestLicenseState({
          state: 'PendingZalo',
          zalo_verify_code: 'SC-M499',
          zalo_contact_phone: '0377472967',
          phone_display: '0912345678',
        });
        authEvents.length = 0;
        const pendingSingleLib = await exportPartLibrarySingleDxfWithGuard({
          file: guestFilesInLibrary[0],
          variant: 'clean_cut_only',
          partCode: 'P1',
        });
        expect(pendingSingleLib.blockedByGuest).toBe(true);
        expect(saveTxtSpy).not.toHaveBeenCalled();
        expect(authEvents.some((e) => e.reason === 'export_dxf')).toBe(true);

        // 3. Mid-Session Upgrade to Web Trial (3 STEP files/day limit):
        const consumedKeys = new Set<string>();
        setSaasJsonTransport(async (endpoint, method, _token, bodyJson) => {
          if (endpoint === '/saas/usage/consume' && method === 'POST') {
            const payload = JSON.parse(bodyJson || '{}');
            expect(payload.action).toBe('step_import');
            const key = String(payload.idempotency_key || '');
            if (consumedKeys.has(key)) {
              return {
                status: 200,
                body: JSON.stringify({
                  ok: true,
                  deduplicated: true,
                  daily_usage: makeSaasMe({ status: 'Trial', stepUsed: consumedKeys.size }).daily_usage,
                }),
              };
            }
            if (consumedKeys.size >= 3) {
              return {
                status: 429,
                body: JSON.stringify({
                  error: 'daily_trial_limit_reached',
                  action: 'step_import',
                  used: 3,
                  limit: 3,
                  reset_at_vn: '2026-12-03T00:00:00+07:00',
                }),
              };
            }
            consumedKeys.add(key);
            return {
              status: 200,
              body: JSON.stringify({
                ok: true,
                deduplicated: false,
                daily_usage: makeSaasMe({ status: 'Trial', stepUsed: consumedKeys.size }).daily_usage,
              }),
            };
          }
          return { status: 200, body: '{}' };
        });

        saveStoredSaasSession({
          accessToken: 'tok_trial_m4',
          me: makeSaasMe({ status: 'Trial', stepUsed: 0 }),
          fetchedAtMs: Date.now(),
        });
        setWebGuestLicenseState({
          state: 'Trial',
          days_left: 29,
          trial_exp: Math.floor(Date.now() / 1000) + 29 * 86400,
        });

        const mockNesting4Parts: NestingResult = {
          stripWidth: 1200,
          stripHeight: 1000,
          utilization: 0.65,
          itemsPlaced: 4,
          placements: guestFilesInLibrary.map((_, idx) => ({
            itemId: idx,
            x: 100 + idx * 200,
            y: 150,
            rotation: 0,
          })),
          svgPath: '',
          itemSources: guestFilesInLibrary.map((f, idx) => ({
            itemId: idx,
            fileId: f.id,
            name: f.name,
            path: f.path,
            cleanCutDxfPath: f.sheetMetalMeta?.cleanCutDxfPath,
            partPolygon: f.partPolygon,
          })),
        };

        // Exporting nested sheet DXF (Active / All / Composite) containing all 4 Guest-staged STEP files MUST throw TRIAL_DAILY_LIMIT on the 4th SHA-256!
        await expect(
          exportActiveNestingSheetToDxf({
            nestingResult: mockNesting4Parts,
            selectedBin: 0,
            batchFiles: guestFilesInLibrary,
            materialPrefix: 'Steel_2mm',
          }),
        ).rejects.toMatchObject({
          name: 'StepCommercialGuardError',
          code: 'TRIAL_DAILY_LIMIT',
        });
        await expect(
          exportAllNestingSheetsToFolder({
            nestingResult: mockNesting4Parts,
            batchFiles: guestFilesInLibrary,
            materialPrefix: 'Steel_2mm',
          }),
        ).rejects.toMatchObject({
          name: 'StepCommercialGuardError',
          code: 'TRIAL_DAILY_LIMIT',
        });
        await expect(
          exportCompositeNestingToDxf({
            nestingResult: mockNesting4Parts,
            batchFiles: guestFilesInLibrary,
            materialPrefix: 'Steel_2mm',
          }),
        ).rejects.toMatchObject({
          name: 'StepCommercialGuardError',
          code: 'TRIAL_DAILY_LIMIT',
        });
        expect(saveTxtSpy).not.toHaveBeenCalled();

        // Exporting all 4 STEP files as PartLibrary ZIP ALSO throws TRIAL_DAILY_LIMIT!
        await expect(
          exportPartLibraryDxfZipWithGuard({
            files: guestFilesInLibrary,
            variant: 'cypcut_annotated',
          }),
        ).rejects.toMatchObject({
          name: 'StepCommercialGuardError',
          code: 'TRIAL_DAILY_LIMIT',
        });
        expect(saveBinSpy).not.toHaveBeenCalled();

        // Exporting single DXF for file #4 ALSO throws TRIAL_DAILY_LIMIT!
        await expect(
          exportPartLibrarySingleDxfWithGuard({
            file: guestFilesInLibrary[3],
            variant: 'cypcut_annotated',
            partCode: 'P4',
          }),
        ).rejects.toMatchObject({
          name: 'StepCommercialGuardError',
          code: 'TRIAL_DAILY_LIMIT',
        });
        expect(saveTxtSpy).not.toHaveBeenCalled();

        // Exporting the first 3 authorized STEP files (single DXF + ZIP + Nesting sheet) in Trial SUCCEEDS!
        const singleTrialOk = await exportPartLibrarySingleDxfWithGuard({
          file: guestFilesInLibrary[0],
          variant: 'cypcut_annotated',
          partCode: 'P1',
        });
        expect(singleTrialOk.exported).toBe(true);
        expect(saveTxtSpy).toHaveBeenCalledTimes(1);

        const trialAllowedZip = await exportPartLibraryDxfZipWithGuard({
          files: guestFilesInLibrary.slice(0, 3),
          variant: 'cypcut_annotated',
        });
        expect(trialAllowedZip.exported).toBe(true);
        expect(trialAllowedZip.fileCount).toBe(3);
        expect(saveBinSpy).toHaveBeenCalledTimes(1);

        // Re-exporting the same 3 STEP files in Clean-Cut mode is SHA-256 idempotent -> SUCCEEDS!
        const trialReExportClean = await exportPartLibraryDxfZipWithGuard({
          files: guestFilesInLibrary.slice(0, 3),
          variant: 'clean_cut_only',
        });
        expect(trialReExportClean.exported).toBe(true);
        expect(saveBinSpy).toHaveBeenCalledTimes(2);

        // Exporting the 4th STEP file in Inspector Modal ALSO hits TRIAL_DAILY_LIMIT!
        await expect(
          exportStepPartDxfWithGuard(
            guestUnfolds[3].res.manifest.uniqueParts[0],
            'cypcut_annotated',
            {
              stepFilePath: guestUnfolds[3].vfsPath,
              fileSha256: guestUnfolds[3].res.fileSha256,
              alreadyAuthorizedSha256: null,
            },
          ),
        ).rejects.toMatchObject({
          name: 'StepCommercialGuardError',
          code: 'TRIAL_DAILY_LIMIT',
        });
        expect(saveTxtSpy).toHaveBeenCalledTimes(1);

        // 4. Desktop .EXE (Tauri mode): Offline-first, 0 SaaS quota limits, saves .zip & .dxf via PlatformAdapter!
        setPlatformModeForTests('tauri');
        const desktopZip = await exportPartLibraryDxfZipWithGuard({
          files: guestFilesInLibrary,
          variant: 'cypcut_annotated',
        });
        expect(desktopZip.exported).toBe(true);
        expect(desktopZip.fileCount).toBe(4);
        expect(saveBinSpy).toHaveBeenCalledTimes(3);

        const desktopSingle4 = await exportPartLibrarySingleDxfWithGuard({
          file: guestFilesInLibrary[3],
          variant: 'clean_cut_only',
          partCode: 'P4',
        });
        expect(desktopSingle4.exported).toBe(true);
        expect(saveTxtSpy).toHaveBeenCalledTimes(2);
      } finally {
        unsubAuth();
      }
    },
    30_000,
  );

  it(
    'wires single .DXF & Xuất ZIP các file DXF + CypCut/CleanCut mode selector into StepAssemblyInspectorModal and PartLibrary (PC 1440px & Tablet 768px)',
    async () => {
      const platform = await bootInMemoryWebPlatform();
      const authEvents: WebGuestPromptRequest[] = [];
      const unsubAuth = subscribeWebAuthModal((req) => authEvents.push(req));

      let lastSavedZip: Uint8Array | null = null;
      let lastSavedZipName = '';
      const saveBinSpy = vi
        .spyOn(platform.dialogs, 'saveBinaryOutput')
        .mockImplementation(async (opts) => {
          lastSavedZip = new Uint8Array(opts.data);
          lastSavedZipName = opts.defaultFileName;
          return opts.defaultFileName;
        });

      let lastSavedDxfName = '';
      let lastSavedDxfContent = '';
      const saveTxtSpy = vi
        .spyOn(platform.dialogs, 'saveTextOutput')
        .mockImplementation(async (opts) => {
          lastSavedDxfName = opts.defaultFileName;
          lastSavedDxfContent = opts.content;
          return opts.defaultFileName;
        });

      try {
        const lrVfsPath = await platform.files.ingestBinaryFile(
          'assembly_multilevel_lr.step',
          new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, 'assembly_multilevel_lr.step'))),
        );

        // 1. Start in Guest mode -> open StepAssemblyInspectorModal -> ZIP button opens SaasAuthGate
        setWebGuestLicenseState({ state: 'NotActivated' });
        const guestUnfold = await authorizeAndUnfoldStepPath(lrVfsPath);

        render(
          <MemoryRouter initialEntries={['/upload']}>
            <Routes>
              <Route
                path="/upload"
                element={
                  <StepAssemblyInspectorModal
                    open={true}
                    stepFilePath={lrVfsPath}
                    displayFileName="assembly_multilevel_lr.step"
                    initialManifest={guestUnfold.manifest}
                    initialAuthorizedSha256={guestUnfold.quotaAuthorizedSha256}
                    onClose={() => {}}
                  />
                }
              />
              <Route path="/library" element={<PartLibrary />} />
            </Routes>
          </MemoryRouter>,
        );

        const modalZipBtn = await screen.findByTestId('step-inspector-export-zip-btn');
        fireEvent.click(modalZipBtn);
        await waitFor(() => {
          expect(authEvents.some((e) => e.reason === 'export_dxf')).toBe(true);
        });
        expect(saveBinSpy).not.toHaveBeenCalled();

        // 2. Unlock Paid Active mid-session -> export ZIP from Modal -> push to PartLibrary -> export single DXF & ZIP on PC 1440px & Tablet 768px
        saveStoredSaasSession({
          accessToken: 'tok_ui_active',
          me: makeSaasMe({ status: 'Active', unlimited: true }),
          fetchedAtMs: Date.now(),
        });
        setWebGuestLicenseState({
          state: 'Active',
          license_key: 'SCQ-PRO-UI',
          plan: 'subscription_1y',
          lease_exp: Math.floor(Date.now() / 1000) + 86400 * 300,
          license_exp: Math.floor(Date.now() / 1000) + 86400 * 300,
          next_verify_due_at: Math.floor(Date.now() / 1000) + 300,
        });

        fireEvent.click(screen.getByTestId('step-inspector-export-zip-btn'));
        await waitFor(() => expect(saveBinSpy).toHaveBeenCalledTimes(1));
        expect(lastSavedZipName).toMatch(/_CypCut_\d+Parts\.zip$/i);
        const modalEntries = await extractZipArchive(lastSavedZip!);
        expect(modalEntries.length).toBeGreaterThanOrEqual(2);

        // Push checked parts to PartLibrary (1440px PC)
        fireEvent.click(screen.getByTestId('step-inspector-push-quote-btn'));
        const libZipBtn = await screen.findByTestId('partlibrary-export-zip-btn');
        fireEvent.click(libZipBtn);
        await waitFor(() => expect(saveBinSpy).toHaveBeenCalledTimes(2));
        const pcLibEntries = await extractZipArchive(lastSavedZip!);
        expect(pcLibEntries.length).toBe(modalEntries.length);

        // Click per-part single DXF button in PC PartLibrary DataGrid!
        const firstStoreFileId = useQuoteStore.getState().files[0].id;
        const pcSingleBtn = await screen.findByTestId(`partlibrary-export-dxf-btn-${firstStoreFileId}`);
        fireEvent.click(pcSingleBtn);
        await waitFor(() => expect(saveTxtSpy).toHaveBeenCalledTimes(1));
        expect(lastSavedDxfName).toMatch(/^P1_.*_CypCut\.dxf$/);
        expect(verifyCypCutDxfStructure(lastSavedDxfContent, 'cypcut_annotated').valid).toBe(true);

        // Verify Tablet 768px PartLibrary ALSO renders & triggers both single .DXF and batch .ZIP cleanly
        cleanup();
        setResponsiveWidthOverrideForTests(768);
        render(
          <MemoryRouter initialEntries={['/library']}>
            <Routes>
              <Route path="/library" element={<PartLibrary />} />
            </Routes>
          </MemoryRouter>,
        );
        const tabletZipBtn = await screen.findByTestId('partlibrary-export-zip-btn');
        fireEvent.click(tabletZipBtn);
        await waitFor(() => expect(saveBinSpy).toHaveBeenCalledTimes(3));

        const tabletSingleBtn = await screen.findByTestId('partlibrary-tablet-export-dxf-btn-0');
        fireEvent.click(tabletSingleBtn);
        await waitFor(() => expect(saveTxtSpy).toHaveBeenCalledTimes(2));
        expect(lastSavedDxfName).toMatch(/^P1_.*_CypCut\.dxf$/);
      } finally {
        unsubAuth();
      }
    },
    30_000,
  );

  it(
    'renders Workshop Production Job Sheet PDF with Vietnamese Bending Instruction Cards (3D Isometric + DxRxC, 2D B1..Bn + concentric CSK TOP ring & legend + Press-Brake table, L/R + CSK + AUTO-RIP + DFM badges, 2D DXF BEND fallback, >10-bend pagination, and ZERO price leaks)',
    async () => {
      const platform = await bootInMemoryWebPlatform();
      saveStoredSaasSession({
        accessToken: 'tok_pdf_active',
        me: makeSaasMe({ status: 'Active', unlimited: true }),
        fetchedAtMs: Date.now(),
      });
      setWebGuestLicenseState({
        state: 'Active',
        license_key: 'SCQ-PRO-PDF',
        plan: 'subscription_1y',
        lease_exp: Math.floor(Date.now() / 1000) + 86400 * 300,
        license_exp: Math.floor(Date.now() / 1000) + 86400 * 300,
        next_verify_due_at: Math.floor(Date.now() / 1000) + 300,
      });

      // Unfold real 3D STEP fixtures covering all Milestone 4 Bending Card cases:
      // 1. assembly_multilevel_lr.step (Left & Right chiral mirror brackets + U-channel)
      // 2. countersink_min_d.step (Flat plate with 0 bends -> MUST NOT generate a Bending Card)
      // 3. l_bracket_90deg.step (Bent bracket enriched with real Layer 0 min-D holes + COUNTERSINK_MARK circles + CSK TOP text)
      // 4. closed_box_autorip.step (Auto-Rip corner weld seams)
      // 5. u_channel_collision.step (DFM press-brake collision warning)
      let quoteFiles: DxfFile[] = [];
      for (const fixtureName of [
        'assembly_multilevel_lr.step',
        'countersink_min_d.step',
        'l_bracket_90deg.step',
        'closed_box_autorip.step',
        'u_channel_collision.step',
      ]) {
        const vfsPath = await platform.files.ingestBinaryFile(
          fixtureName,
          new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, fixtureName))),
        );
        const res = await authorizeAndUnfoldStepPath(vfsPath, { displayFileName: fixtureName });
        const qm = new Map(
          res.manifest.uniqueParts
            .filter((p) => (p.classification === 'flat_sheet' || p.classification === 'folded_sheet') && p.unfoldSuccess)
            .map((p) => [p.partId, Math.max(2, p.bomQuantity)]),
        );
        const merged = await buildAndMergeStepPartsIntoQuote({
          manifest: res.manifest,
          selectedPartQuantities: qm,
          selectedMaterialGroup: 'Stainless Steel',
          selectedMaterialGrade: '304',
          existingFiles: quoteFiles,
          fileSha256: res.fileSha256,
        });
        quoteFiles = merged.nextFiles;
      }

      // Inject 2 real SHSP-format countersink holes (Layer 0 min-D Ø5.2 + COUNTERSINK_MARK Ø11.0 + "CSK D11.0 (TOP)" text)
      // directly into the bent L-bracket's annotated DXF in VFS so both the 2D magenta dashed CSK rings AND the `(MẶT TRÊN)` badge render!
      const bentLBracketIdx = quoteFiles.findIndex(
        (f) => f.sheetMetalMeta?.sourceStepFileName === 'l_bracket_90deg.step',
      );
      expect(bentLBracketIdx).toBeGreaterThanOrEqual(0);
      const bentLFile = quoteFiles[bentLBracketIdx];
      const rawBentLDxf = await platform.files.readTextFile(bentLFile.path);
      const bbox = bentLFile.partPolygon!.boundingBox;
      const csk1X = (bbox.minX + bbox.width * 0.22).toFixed(4);
      const csk2X = (bbox.minX + bbox.width * 0.78).toFixed(4);
      const csk1Y = (bbox.minY + bbox.height * 0.30).toFixed(4);
      const csk2Y = (bbox.minY + bbox.height * 0.70).toFixed(4);
      const cskEntitiesBlock = [
        '0', 'CIRCLE', '8', '0', '6', 'CONTINUOUS', '62', '7', '10', csk1X, '20', csk1Y, '30', '0.0', '40', '2.6',
        '0', 'CIRCLE', '8', 'COUNTERSINK_MARK', '6', 'DASHED', '62', '6', '10', csk1X, '20', csk1Y, '30', '0.0', '40', '5.5',
        '0', 'TEXT', '8', 'COUNTERSINK_MARK', '6', 'CONTINUOUS', '62', '6', '10', csk1X, '20', csk1Y, '30', '0.0', '40', '2.5', '50', '0.0', '1', 'CSK D11.0 (TOP)',
        '0', 'CIRCLE', '8', '0', '6', 'CONTINUOUS', '62', '7', '10', csk2X, '20', csk2Y, '30', '0.0', '40', '2.6',
        '0', 'CIRCLE', '8', 'COUNTERSINK_MARK', '6', 'DASHED', '62', '6', '10', csk2X, '20', csk2Y, '30', '0.0', '40', '5.5',
        '0', 'TEXT', '8', 'COUNTERSINK_MARK', '6', 'CONTINUOUS', '62', '6', '10', csk2X, '20', csk2Y, '30', '0.0', '40', '2.5', '50', '0.0', '1', 'CSK D11.0 (TOP)',
      ].join('\n');
      const updatedBentLDxf = rawBentLDxf.replace(
        /\n0\nENDSEC\n0\nEOF\s*$/,
        `\n${cskEntitiesBlock}\n0\nENDSEC\n0\nEOF\n`,
      );
      const cskBentVfsPath = await platform.files.ingestTextFile(
        'Ke_Goc_90_CoLoVat_CSK.dxf',
        updatedBentLDxf,
      );
      quoteFiles[bentLBracketIdx] = {
        ...bentLFile,
        name: 'Ke_Góc_90_Lỗ_Vát_CSK.dxf',
        path: cskBentVfsPath,
        sheetMetalMeta: {
          ...bentLFile.sheetMetalMeta!,
          countersinkCount: 2,
          lockMirrorInNesting: true,
        },
      };

      // Inject secret commercial prices onto EVERY file to prove ZERO price leakage into JobSheetPlan or PDF stream!
      quoteFiles = quoteFiles.map((f, idx) => ({
        ...f,
        unitFabricationCost: 147_890 + idx * 1000,
        totalFabricationCost: 591_560 + idx * 4000,
        bendingCost: 68_420,
      }));

      // Also ingest a pure 2D .DXF part with BEND_UP & BEND_DOWN layers (NO 3D isometricThumbDataUrl & NO bbox3DMm!)
      const twoDDxfWithBends = [
        '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1021', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
        '0', 'SECTION', '2', 'ENTITIES',
        '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1',
        '10', '0', '20', '0', '10', '220', '20', '0', '10', '220', '20', '140', '10', '0', '20', '140',
        '0', 'LINE', '8', 'BEND_UP', '10', '60', '20', '0', '11', '60', '21', '140',
        '0', 'LINE', '8', 'BEND_DOWN', '10', '160', '20', '0', '11', '160', '21', '140',
        '0', 'ENDSEC', '0', 'EOF', '',
      ].join('\n');
      const vfs2dPath = await platform.files.ingestTextFile('Mang_Cap_2D_CoChan.dxf', twoDDxfWithBends);
      const split2d = await processAndSplitDxfFiles([vfs2dPath]);
      expect(split2d.files).toHaveLength(1);
      const dxf2dBentPart: DxfFile = {
        ...split2d.files[0],
        name: 'Máng_Cáp_2D_Có_Chấn.dxf',
        quantity: 5,
        status: 'ok',
        materialGroup: 'Mild Steel',
        materialGrade: 'CT3',
        materialThickness: 2.0,
        unitFabricationCost: 93_450,
        totalFabricationCost: 467_250,
        bendingCost: 35_000,
      };
      expect(dxf2dBentPart.sheetMetalMeta?.sourceFormat).toBe('dxf_2d');
      expect(dxf2dBentPart.sheetMetalMeta?.effectiveBendStrokes).toBe(2);
      expect(dxf2dBentPart.sheetMetalMeta?.isometricThumbDataUrl).toBeUndefined();
      expect(dxf2dBentPart.sheetMetalMeta?.bbox3DMm).toBeUndefined();
      quoteFiles.push(dxf2dBentPart);

      // Also add a synthetic multi-bend part (14 bends > 10 rows per card) to verify multi-page continuation without overflow!
      const manyBendGroups = Array.from({ length: 14 }, (_, i) => ({
        groupId: `B${i + 1}`,
        direction: (i % 2 === 0 ? 'UP' : 'DOWN') as 'UP' | 'DOWN',
        angleDeg: i === 13 ? 135 : 90,
        cadInnerRadiusMm: 1.5,
        effectiveInnerRadiusMm: 1.6,
        activeLengthMm: 180,
        spanLengthMm: 180,
        strokesCount: 1,
        estimatedTonnage: 4.2,
        segments2D: [
          {
            start: [15 + i * 18, 0] as [number, number],
            end: [15 + i * 18, 180] as [number, number],
          },
        ],
      }));
      const multiBendFile: DxfFile = {
        ...dxf2dBentPart,
        id: 'multi-bend-14',
        name: 'Vách_Tủ_14_Nhát_Chấn.dxf',
        path: 'vfs://synthetic/Vach_Tu_14_Nhat_Chan.dxf',
        originalFilePath: undefined,
        quantity: 3,
        partPolygon: {
          exterior: [
            [0, 0],
            [280, 0],
            [280, 180],
            [0, 180],
          ],
          holes: [],
          boundingBox: { minX: 0, minY: 0, maxX: 280, maxY: 180, width: 280, height: 180 },
        },
        metadata: {
          cutLength: 920,
          pierceCount: 1,
          area: 50400,
          dimensions: { width: 280, height: 180 },
        },
        sheetMetalMeta: {
          ...dxf2dBentPart.sheetMetalMeta!,
          bendGroups: manyBendGroups,
          effectiveBendStrokes: 14,
        },
      };
      quoteFiles.push(multiBendFile);

      const sampleNesting: NestingResult = {
        stripWidth: 2440,
        stripHeight: 1220,
        utilization: 0.71,
        itemsPlaced: quoteFiles.length,
        placements: quoteFiles.map((_, idx) => ({
          itemId: idx,
          x: 160 + idx * 210,
          y: 300,
          rotation: 0,
        })),
        svgPath: '',
        svgString:
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2440 1220"><rect width="2440" height="1220" fill="#f8fafc" stroke="#334155" stroke-width="4"/></svg>',
        itemSources: quoteFiles.map((f, idx) => ({
          itemId: idx,
          fileId: f.id,
          name: f.name,
          path: f.path,
        })),
      };

      const { pdfBytes, plan, pageCount, defaultFilename } = await generateJobSheetPdfBytes({
        files: quoteFiles,
        nestingResult: sampleNesting,
        quoteNumber: 'LSX-2026-M4',
        clientName: 'Công ty Cơ Khí Chính Xác Đại Việt',
        notes: 'Kiểm kỹ vế Trái/Phải, mặt lỗ vát CSK và chấm hàn kín góc hộp tự xẻ trước sơn tĩnh điện.',
      });

      // 1. Only parts with effectiveBendStrokes > 0 produce Bending Instruction Cards (flat plate is excluded!)
      const bentFiles = quoteFiles.filter((f) => (f.sheetMetalMeta?.effectiveBendStrokes ?? 0) > 0);
      const flatFiles = quoteFiles.filter((f) => (f.sheetMetalMeta?.effectiveBendStrokes ?? 0) === 0);
      expect(flatFiles.length).toBeGreaterThanOrEqual(1);
      expect(plan.bendingCards).toHaveLength(bentFiles.length);

      // 2. Verify Left/Right mirror cards, 3D bbox DxRxC, real CSK TOP side hint, AUTO-RIP, DFM warning, and 2D DXF safe fallback
      const leftCard = plan.bendingCards.find((c) => c.chirality === 'left');
      const rightCard = plan.bendingCards.find((c) => c.chirality === 'right');
      expect(leftCard).toBeDefined();
      expect(rightCard).toBeDefined();
      expect(leftCard!.bbox3DText).toMatch(/\d+.*×.*\d+.*×.*\d+\s*mm/);
      expect(leftCard!.mirrorPartnerCode).toBe(rightCard!.partCode);
      expect(leftCard!.warningBadges.some((b) => b.kind === 'mirror_left')).toBe(true);
      expect(rightCard!.warningBadges.some((b) => b.kind === 'mirror_right')).toBe(true);

      const cskBentCard = plan.bendingCards.find((c) => c.fileId === quoteFiles[bentLBracketIdx].id);
      expect(cskBentCard).toBeDefined();
      expect(cskBentCard!.countersinkCount).toBe(2);
      expect(cskBentCard!.countersinkSideHint).toBe('MẶT TRÊN');
      expect(
        cskBentCard!.warningBadges.some(
          (b) => b.kind === 'countersink' && b.label.includes('(MẶT TRÊN)'),
        ),
      ).toBe(true);

      const autoRipCard = plan.bendingCards.find((c) => c.autoRippedSeamCount > 0);
      expect(autoRipCard).toBeDefined();
      expect(autoRipCard!.warningBadges.some((b) => b.kind === 'auto_rip')).toBe(true);

      const dfmCard = plan.bendingCards.find((c) => c.dfmNotesVi.length > 0);
      expect(dfmCard).toBeDefined();

      const dxf2dCard = plan.bendingCards.find((c) => c.fileId === dxf2dBentPart.id);
      expect(dxf2dCard).toBeDefined();
      expect(dxf2dCard!.sourceFormat).toBe('dxf_2d');
      expect(dxf2dCard!.isometricThumbDataUrl).toBeNull();
      expect(dxf2dCard!.bbox3DText).toBeNull();
      expect(dxf2dCard!.bendRows).toHaveLength(2);
      expect(dxf2dCard!.bendRows[0].radiusAndVDieText).toContain('V');

      // 3. ZERO price leakage in both structured JobSheetPlan AND raw uncompressed PDF stream!
      const planJson = JSON.stringify(plan);
      const rawPdfLatin1 = Buffer.from(pdfBytes).toString('latin1');
      for (const secretPrice of [
        '147890',
        '147,890',
        '591560',
        '591,560',
        '68420',
        '68,420',
        '93450',
        '93,450',
        '467250',
        '467,250',
      ]) {
        expect(planJson).not.toContain(secretPrice);
        expect(rawPdfLatin1).not.toContain(secretPrice);
      }

      // 4. Valid PDF structure & multi-page count (Page 1 + 1 Sheet + Bending Cards + 1 continuation page for 14-bend part)
      expect(String.fromCharCode(...pdfBytes.slice(0, 5))).toBe('%PDF-');
      expect(defaultFilename).toBe('LenhCat_LSX-2026-M4.pdf');
      expect(pageCount).toBeGreaterThanOrEqual(1 + plan.sheets.length + plan.bendingCards.length + 1);

      // 5. Verify generateAndSaveJobSheetPdf saves cleanly via PlatformAdapter.dialogs.saveBinaryOutput
      const savePdfSpy = vi
        .spyOn(platform.dialogs, 'saveBinaryOutput')
        .mockResolvedValue(defaultFilename);
      const savedOk = await generateAndSaveJobSheetPdf({
        files: quoteFiles,
        nestingResult: sampleNesting,
        quoteNumber: 'LSX-2026-M4',
        clientName: 'Công ty Cơ Khí Chính Xác Đại Việt',
      });
      expect(savedOk).toBe(true);
      expect(savePdfSpy).toHaveBeenCalledTimes(1);

      // Persist real generated PDF to debug_output/milestone4-pdf-cards/ for WinRT PNG visual verification!
      fs.mkdirSync(DEBUG_PDF_DIR, { recursive: true });
      fs.writeFileSync(path.join(DEBUG_PDF_DIR, defaultFilename), pdfBytes);
    },
    30_000,
  );

  it(
    'suppresses false mirror-pair badges & _VeTrai_L suffixes on standalone asymmetric parts (re-enabling them once an opposite-handed partner is paired) and clips stray FORMING_MARK lines inside Zone 2 on PDF',
    async () => {
      const platform = await bootInMemoryWebPlatform();
      saveStoredSaasSession({
        accessToken: 'tok_reg_active',
        me: makeSaasMe({ status: 'Active', unlimited: true }),
        fetchedAtMs: Date.now(),
      });
      setWebGuestLicenseState({
        state: 'Active',
        license_key: 'SCQ-PRO-REG',
        plan: 'subscription_1y',
        lease_exp: Math.floor(Date.now() / 1000) + 86400 * 300,
        license_exp: Math.floor(Date.now() / 1000) + 86400 * 300,
        next_verify_due_at: Math.floor(Date.now() / 1000) + 300,
      });

      // Unfold l_bracket_90deg and craft a standalone chiral part (chirality='left', NO mirrorPartnerFileId)
      const bracketBytes = new Uint8Array(
        fs.readFileSync(path.join(FIXTURES_DIR, 'l_bracket_90deg.step')),
      );
      const vfsBracketPath = await platform.files.ingestBinaryFile('standalone_chiral.step', bracketBytes);
      const res = await authorizeAndUnfoldStepPath(vfsBracketPath, {
        displayFileName: 'standalone_chiral.step',
      });
      const basePart = res.manifest.uniqueParts[0];

      // Inject a far-out stray FORMING_MARK line into the annotated DXF to test PDF Zone 2 clipping & scale guard
      const rawAnnot = await platform.files.readTextFile(basePart.annotatedDxfPath!);
      const withStrayForming = rawAnnot.replace(
        /\n0\nENDSEC\n0\nEOF\s*$/,
        '\n0\nLINE\n8\nFORMING_MARK\n6\nDASHED\n62\n5\n10\n5000\n20\n-3000\n11\n5000\n21\n-3500\n0\nENDSEC\n0\nEOF\n',
      );
      const strayDxfPath = await platform.files.ingestTextFile('standalone_chiral_stray.annotated.dxf', withStrayForming);

      const standaloneChiralPart = {
        ...basePart,
        partName: 'Nap_May_Khong_Doi_Xung',
        annotatedDxfPath: strayDxfPath,
        meta: {
          ...basePart.meta,
          chirality: 'left' as const,
          mirrorPartnerFileId: undefined,
          canonicalGeometryHash: 'hash_standalone_chiral_001',
        },
      };
      const standaloneManifest = {
        ...res.manifest,
        uniqueParts: [standaloneChiralPart],
      };

      // 1. StepAssemblyInspectorModal must NOT show Vế Trái (L) chip on a standalone asymmetric part
      render(
        <MemoryRouter initialEntries={['/upload']}>
          <Routes>
            <Route
              path="/upload"
              element={
                <StepAssemblyInspectorModal
                  open={true}
                  stepFilePath={vfsBracketPath}
                  displayFileName="standalone_chiral.step"
                  initialManifest={standaloneManifest}
                  initialAuthorizedSha256={res.fileSha256}
                  onClose={() => {}}
                />
              }
            />
          </Routes>
        </MemoryRouter>,
      );
      await screen.findByTestId('step-assembly-inspector-modal');
      expect(screen.queryByTestId('step-chirality-badge-left')).toBeNull();
      expect(screen.queryByTestId('step-chirality-badge-right')).toBeNull();
      cleanup();

      // 2. Single DXF & ZIP exports MUST NOT append `_VeTrai_L` when there is no mirror partner
      let capturedSingleName = '';
      vi.spyOn(platform.dialogs, 'saveTextOutput').mockImplementation(async (opts) => {
        capturedSingleName = opts.defaultFileName;
        return opts.defaultFileName;
      });
      let capturedZipBytes: Uint8Array | null = null;
      vi.spyOn(platform.dialogs, 'saveBinaryOutput').mockImplementation(async (opts) => {
        capturedZipBytes = new Uint8Array(opts.data);
        return opts.defaultFileName;
      });

      await exportStepPartDxfWithGuard(standaloneChiralPart, 'cypcut_annotated', {
        stepFilePath: vfsBracketPath,
        fileSha256: res.fileSha256,
        alreadyAuthorizedSha256: res.fileSha256,
      });
      expect(capturedSingleName).not.toContain('VeTrai_L');

      await exportStepAssemblyZipWithGuard({
        manifest: standaloneManifest,
        selectedPartQuantities: new Map([[standaloneChiralPart.partId, 1]]),
        variant: 'cypcut_annotated',
      });
      const soloZipEntries = await extractZipArchive(capturedZipBytes!);
      expect(soloZipEntries[0].fileName).not.toContain('VeTrai_L');

      // 3. Pushing to quote & generating Job Sheet PDF -> NO `_VeTrai_L`, NO `mirror_left` badge, AND PDF contains clip (`W\nn`)!
      const mergedSolo = await buildAndMergeStepPartsIntoQuote({
        manifest: standaloneManifest,
        selectedPartQuantities: new Map([[standaloneChiralPart.partId, 1]]),
        selectedMaterialGroup: 'Mild Steel',
        selectedMaterialGrade: 'CT3',
        existingFiles: [],
        fileSha256: res.fileSha256,
      });
      expect(mergedSolo.nextFiles).toHaveLength(1);
      expect(mergedSolo.nextFiles[0].name).not.toContain('VeTrai_L');

      await exportPartLibrarySingleDxfWithGuard({
        file: mergedSolo.nextFiles[0],
        variant: 'cypcut_annotated',
        partCode: 'P1',
      });
      expect(capturedSingleName).not.toContain('VeTrai_L');

      const soloPdf = await generateJobSheetPdfBytes({
        files: mergedSolo.nextFiles,
        nestingResult: {
          stripWidth: 500,
          stripHeight: 500,
          utilization: 0.4,
          itemsPlaced: 1,
          placements: [{ itemId: 0, x: 50, y: 50, rotation: 0 }],
          svgPath: '',
          itemSources: [{ itemId: 0, fileId: mergedSolo.nextFiles[0].id, name: mergedSolo.nextFiles[0].name, path: mergedSolo.nextFiles[0].path }],
        },
        quoteNumber: 'LSX-REG-SOLO',
      });
      expect(soloPdf.plan.bendingCards).toHaveLength(1);
      expect(soloPdf.plan.bendingCards[0].chirality).toBe('symmetric');
      expect(soloPdf.plan.bendingCards[0].warningBadges.some((b) => b.kind === 'mirror_left' || b.kind === 'mirror_right')).toBe(false);
      // Confirm PDF vector graphics clip operator (`W` + `n`) wraps Zone 2 drawing
      const soloRawPdf = Buffer.from(soloPdf.pdfBytes).toString('latin1');
      expect(soloRawPdf).toMatch(/\bW\s+n\b/);

      // 4. Now import the opposite-handed partner from a SECOND separate STEP file -> BOTH become paired L/R!
      const rightPartnerPart = {
        ...standaloneChiralPart,
        partId: 'part_right_separate',
        partName: 'Nap_May_Khong_Doi_Xung',
        meta: {
          ...standaloneChiralPart.meta,
          stepSolidId: 'part_right_separate',
          chirality: 'right' as const,
          mirrorPartnerFileId: undefined,
        },
      };
      const mergedPair = await buildAndMergeStepPartsIntoQuote({
        manifest: {
          ...standaloneManifest,
          sourceFileName: 'standalone_chiral_right.step',
          uniqueParts: [rightPartnerPart],
        },
        selectedPartQuantities: new Map([[rightPartnerPart.partId, 1]]),
        selectedMaterialGroup: 'Mild Steel',
        selectedMaterialGrade: 'CT3',
        existingFiles: mergedSolo.nextFiles,
        fileSha256: 'b'.repeat(64),
      });
      expect(mergedPair.nextFiles).toHaveLength(2);
      const [fileL, fileR] = mergedPair.nextFiles;
      expect(fileL.sheetMetalMeta?.mirrorPartnerFileId).toBe(fileR.id);
      expect(fileR.sheetMetalMeta?.mirrorPartnerFileId).toBe(fileL.id);

      await exportPartLibraryDxfZipWithGuard({
        files: mergedPair.nextFiles,
        variant: 'cypcut_annotated',
      });
      const pairedZipEntries = await extractZipArchive(capturedZipBytes!);
      expect(pairedZipEntries.some((e) => e.fileName.includes('_VeTrai_L_CypCut.dxf'))).toBe(true);
      expect(pairedZipEntries.some((e) => e.fileName.includes('_VePhai_R_CypCut.dxf'))).toBe(true);

      const pairedPdf = await generateJobSheetPdfBytes({
        files: mergedPair.nextFiles,
        nestingResult: {
          stripWidth: 500,
          stripHeight: 500,
          utilization: 0.6,
          itemsPlaced: 2,
          placements: [
            { itemId: 0, x: 50, y: 50, rotation: 0 },
            { itemId: 1, x: 250, y: 50, rotation: 0 },
          ],
          svgPath: '',
          itemSources: mergedPair.nextFiles.map((f, i) => ({ itemId: i, fileId: f.id, name: f.name, path: f.path })),
        },
        quoteNumber: 'LSX-REG-PAIR',
      });
      expect(pairedPdf.plan.bendingCards.some((c) => c.chirality === 'left' && c.warningBadges.some((b) => b.kind === 'mirror_left'))).toBe(true);
      expect(pairedPdf.plan.bendingCards.some((c) => c.chirality === 'right' && c.warningBadges.some((b) => b.kind === 'mirror_right'))).toBe(true);
    },
    30_000,
  );
});
