import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const tauriCoreMocks = vi.hoisted(() => ({
  invoke: vi.fn(),
}));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriCoreMocks.invoke,
}));
import * as dbConn from '@smart-cut/core/database/connection';
import { convertDxfContent } from '@smart-cut/core/lib/dxf-converter';
import {
  DEFAULT_SHOP_BEND_RULES,
  computeAngleScaledBendAllowance,
} from '@smart-cut/core/services/bendCompensationService';
import { calculatePartBendingCost } from '@smart-cut/core/services/bendingPricingService';
import { findDuplicatePartsByGeometryHash } from '@smart-cut/core/services/duplicateDetectionService';
import { analyzeDxfContentForParts } from '@smart-cut/core/services/dxfPartSplitterService';
import type { StepUnfoldManifest, StepUnfoldRequest } from '@smart-cut/core/types';
import { MAX_WEB_STEP_BYTES, WebComputeService } from '../platform/web/WebComputeService';
import { WebFileService } from '../platform/web/WebFileService';
import { createTauriPlatform } from '../platform/tauri/TauriPlatform';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const FIXTURES_DIR = path.join(REPO_ROOT, 'step-unfold-engine', 'tests', 'fixtures');
const NATIVE_CLI_EXE = path.join(REPO_ROOT, 'binaries', 'smartcut-step-unfold.exe');
const PUBLIC_WASM_BIN = path.join(REPO_ROOT, 'smart-cut-quote', 'public', 'wasm', 'smart_cut_step_wasm.wasm');

function buildStepRequest(
  stepFilePath: string,
  displayFileName: string,
  overrides: Partial<StepUnfoldRequest> = {},
): StepUnfoldRequest {
  return {
    requestId: `test-${displayFileName}`,
    stepFilePath,
    displayFileName,
    materialGroup: 'Mild Steel',
    densityKgPerDm3: 7.85,
    utsMpa: 420,
    hasDirectionalSurface: false,
    compensationMode: 'shop_bend_deduction',
    defaultKFactor: 0.38,
    shopRules: DEFAULT_SHOP_BEND_RULES,
    dxfExportVariant: 'cypcut_annotated',
    ...overrides,
  };
}

async function unfoldFixtureViaWebWasm(
  fixtureName: string,
  overrides: Partial<StepUnfoldRequest> = {},
): Promise<{ manifest: StepUnfoldManifest; vfs: WebFileService }> {
  const vfs = new WebFileService({ disableIndexedDb: true });
  const compute = new WebComputeService(vfs);
  const rawBytes = new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, fixtureName)));
  const vfsStepPath = await vfs.ingestBinaryFile(fixtureName, rawBytes);
  const manifest = await compute.unfoldStepAssembly(
    buildStepRequest(vfsStepPath, fixtureName, overrides),
  );
  return { manifest, vfs };
}

function unfoldFixtureViaNativeCli(
  fixtureName: string,
  overrides: Partial<StepUnfoldRequest> = {},
): StepUnfoldManifest {
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scq-m2-cli-test-'));
  const outDir = path.join(stageDir, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  const reqPath = path.join(stageDir, 'request.json');
  const fixturePath = path.join(FIXTURES_DIR, fixtureName);
  const req = buildStepRequest(fixturePath, fixtureName, overrides);
  fs.writeFileSync(reqPath, JSON.stringify(req, null, 2), 'utf-8');

  execFileSync(NATIVE_CLI_EXE, ['--request', reqPath, '--output-dir', outDir], {
    stdio: 'pipe',
    timeout: 60_000,
  });

  const manifestJson = fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf-8');
  return JSON.parse(manifestJson) as StepUnfoldManifest;
}

describe('Milestone 2 — C++20 OCCT + Clipper2 SHSP Engine (Sidecar CLI & WebAssembly)', () => {
  it('ships both standalone Desktop sidecar EXE and < 25 MiB Cloudflare-safe WASM binary', () => {
    expect(fs.existsSync(NATIVE_CLI_EXE)).toBe(true);
    expect(fs.existsSync(PUBLIC_WASM_BIN)).toBe(true);

    const wasmStats = fs.statSync(PUBLIC_WASM_BIN);
    expect(wasmStats.size).toBeGreaterThan(1_000_000);
    expect(wasmStats.size).toBeLessThan(25 * 1024 * 1024);
  });

  it('achieves <= 0.15 mm flat blank accuracy across 30°, 45°, 90°, 135° with exact Native <-> WASM parity', async () => {
    const leg1 = 60.0;
    const leg2 = 50.0;
    const widthY = 140.0;
    const t = 2.0;
    const rCad = 2.0;

    for (const angleDeg of [30, 45, 90, 135]) {
      const fixtureName = `l_bracket_${angleDeg}deg.step`;
      const { manifest: wasmManifest } = await unfoldFixtureViaWebWasm(fixtureName);
      const cliManifest = unfoldFixtureViaNativeCli(fixtureName);

      expect(wasmManifest.uniqueParts).toHaveLength(1);
      expect(cliManifest.uniqueParts).toHaveLength(1);

      const wp = wasmManifest.uniqueParts[0];
      const cp = cliManifest.uniqueParts[0];
      expect(wp.unfoldSuccess).toBe(true);
      expect(cp.unfoldSuccess).toBe(true);

      const comp = computeAngleScaledBendAllowance({
        angleDeg,
        thicknessMm: t,
        cadInnerRadiusMm: rCad,
        materialGroup: 'Mild Steel',
        mode: 'shop_bend_deduction',
        defaultKFactor: 0.38,
        shopRules: DEFAULT_SHOP_BEND_RULES,
      });
      const ossbActual = (comp.actualInnerRadiusMm + t) * Math.tan((0.5 * angleDeg * Math.PI) / 180);
      const expectedUnfoldedSpan = leg1 - ossbActual + comp.bendAllowanceShopMm + (leg2 - ossbActual);
      const expW = Math.max(widthY, expectedUnfoldedSpan);
      const expH = Math.min(widthY, expectedUnfoldedSpan);

      expect(Math.abs((wp.flatWidthMm ?? 0) - expW)).toBeLessThanOrEqual(0.15);
      expect(Math.abs((wp.flatHeightMm ?? 0) - expH)).toBeLessThanOrEqual(0.15);
      expect(Math.abs((cp.flatWidthMm ?? 0) - expW)).toBeLessThanOrEqual(0.15);
      expect(Math.abs((cp.flatHeightMm ?? 0) - expH)).toBeLessThanOrEqual(0.15);

      // Cross-target Native EXE vs WebAssembly parity <= 0.01 mm
      expect(Math.abs((wp.flatWidthMm ?? 0) - (cp.flatWidthMm ?? 0))).toBeLessThanOrEqual(0.01);
      expect(Math.abs((wp.flatHeightMm ?? 0) - (cp.flatHeightMm ?? 0))).toBeLessThanOrEqual(0.01);
    }
  }, 30_000);

  it('decomposes multi-level STEP assembly, deduplicates SO(3) parts, separates L/R chiral mirrors, and filters bolts & tubes', async () => {
    const { manifest, vfs } = await unfoldFixtureViaWebWasm('assembly_multilevel_lr.step');

    expect(manifest.totalRawOccurrences).toBe(7);
    expect(manifest.uniqueParts).toHaveLength(5);

    const symU = manifest.uniqueParts.find(
      (p) => p.unfoldSuccess && p.bomQuantity === 2 && p.meta.chirality === 'symmetric',
    );
    expect(symU).toBeDefined();

    const leftPart = manifest.uniqueParts.find((p) => p.meta.chirality === 'left');
    const rightPart = manifest.uniqueParts.find((p) => p.meta.chirality === 'right');
    expect(leftPart).toBeDefined();
    expect(rightPart).toBeDefined();
    expect(leftPart!.partId).not.toBe(rightPart!.partId);
    expect(leftPart!.meta.mirrorPartnerFileId).toBe(rightPart!.partId);
    expect(rightPart!.meta.mirrorPartnerFileId).toBe(leftPart!.partId);
    expect(
      leftPart!.meta.dfmWarnings.some((w) => w.code === 'MIRROR_PAIR_OPPOSITE_BEND_HANDEDNESS'),
    ).toBe(true);

    const bolts = manifest.uniqueParts.find((p) => p.classification === 'solid_or_hardware');
    expect(bolts).toBeDefined();
    expect(bolts!.bomQuantity).toBe(2);
    expect(bolts!.unfoldSuccess).toBe(false);

    const rhsTube = manifest.uniqueParts.find((p) => p.classification === 'closed_tube_or_profile');
    expect(rhsTube).toBeDefined();
    expect(rhsTube!.bomQuantity).toBe(1);
    expect(rhsTube!.unfoldSuccess).toBe(false);

    // Verify GLB v2 binary magic header & SVG thumbnail on unfolded parts
    const glbBytes = await vfs.readBinaryFile(symU!.previewMeshGlbPath!);
    expect(new TextDecoder().decode(glbBytes.subarray(0, 4))).toBe('glTF');
    const glbVersion = new DataView(glbBytes.buffer, glbBytes.byteOffset, glbBytes.byteLength).getUint32(4, true);
    expect(glbVersion).toBe(2);
    expect(symU!.meta.isometricThumbDataUrl?.startsWith('data:image/svg+xml;base64,')).toBe(true);

    // Feed SheetMetalPartMeta directly into Milestone 1 calculatePartBendingCost
    const bendQuote = calculatePartBendingCost({
      quantity: symU!.bomQuantity,
      thicknessMm: symU!.meta.detectedThicknessMm,
      partWeightKg: symU!.meta.partWeightKg,
      effectiveBendStrokes: symU!.meta.effectiveBendStrokes,
      maxBendSpanMm: symU!.meta.maxBendSpanMm,
      settings: {
        bending_enabled_auto: true,
        bending_base_rate_per_stroke: 3000,
        bending_thickness_factor_per_mm: 0.25,
        bending_long_span_threshold_mm: 1200,
        bending_long_span_multiplier: 1.5,
        bending_heavy_part_threshold_kg: 20,
        bending_heavy_part_multiplier: 1.8,
        bending_min_charge_per_part_type: 0,
      },
    });
    expect(bendQuote.effectiveStrokes).toBe(2);
    expect(bendQuote.totalBendingCost).toBeGreaterThan(0);
  });

  it('splits flattened multi-body TopoDS_Compound STEP files into distinct sheet-metal parts', async () => {
    const { manifest } = await unfoldFixtureViaWebWasm('multibody_compound.step');
    expect(manifest.totalRawOccurrences).toBe(2);
    expect(manifest.uniqueParts).toHaveLength(2);
    expect(manifest.uniqueParts.every((p) => p.unfoldSuccess)).toBe(true);
  });

  it('unfolds sharp zero-radius bends R_i = 0 (both R_o = t and mitered R_o = 0) at 90° and obtuse 135° with R_{n,shop} > 0', async () => {
    for (const fixture of ['sharp_r0_90deg.step', 'sharp_r0_135deg.step', 'sharp_mitered_r0_ro0.step']) {
      const { manifest } = await unfoldFixtureViaWebWasm(fixture);
      expect(manifest.uniqueParts).toHaveLength(1);
      const p = manifest.uniqueParts[0];
      expect(p.unfoldSuccess).toBe(true);
      expect(p.meta.effectiveBendStrokes).toBe(1);
      expect(
        p.meta.dfmWarnings.some((w) => w.code === 'ZERO_RADIUS_SHARP_BEND_SYNTHESIZED'),
      ).toBe(true);
    }

    const { manifest: mitered } = await unfoldFixtureViaWebWasm('sharp_mitered_r0_ro0.step');
    expect(Math.abs((mitered.uniqueParts[0].flatWidthMm ?? 0) - 120.0)).toBeLessThanOrEqual(0.15);
    expect(Math.abs((mitered.uniqueParts[0].flatHeightMm ?? 0) - 96.6)).toBeLessThanOrEqual(0.15);
  });

  it('extracts min D on Layer 0 for countersink & knife-edge countersink holes and isolates outer cone to COUNTERSINK_MARK', async () => {
    const { manifest, vfs } = await unfoldFixtureViaWebWasm('countersink_min_d.step');
    const part = manifest.uniqueParts[0];
    expect(part.unfoldSuccess).toBe(true);
    expect(part.meta.countersinkCount).toBe(2);
    expect(part.meta.lockMirrorInNesting).toBe(true);
    expect(part.meta.dfmWarnings.some((w) => w.code === 'COUNTERSINK_MIN_DIAMETER_APPLIED')).toBe(true);
    expect(part.meta.dfmWarnings.some((w) => w.code === 'SURFACE_GRAIN_OR_CSINK_NO_MIRROR')).toBe(true);

    const cleanDxf = await vfs.readTextFile(part.cleanCutDxfPath!);
    const annotDxf = await vfs.readTextFile(part.annotatedDxfPath!);

    expect(cleanDxf).not.toContain('COUNTERSINK_MARK');
    expect(annotDxf).toContain('COUNTERSINK_MARK');

    // Verify @smart-cut/core DXF converter sees closed contour + exact min-D holes (R=2.6 & R=3.0, NOT outer cone R=5.0/6.0!)
    const convClean = await convertDxfContent(cleanDxf, { filename: 'countersink_clean.dxf' });
    expect(convClean.success).toBe(true);
    expect(convClean.json?.items).toHaveLength(1);
    const analysis = await analyzeDxfContentForParts(annotDxf, 'countersink_annot.dxf');
    expect(analysis.parts.length).toBe(1);

    // Parse exact DXF group-code pairs (code, value) for CIRCLE entities on Layer 0
    const lines = cleanDxf.replace(/\r\n/g, '\n').split('\n');
    const circleRadii: number[] = [];
    let inCircle = false;
    for (let i = 0; i + 1 < lines.length; i += 2) {
      const code = Number(lines[i].trim());
      const val = lines[i + 1].trim();
      if (code === 0) {
        inCircle = val === 'CIRCLE';
      } else if (inCircle && code === 40) {
        circleRadii.push(Number(val));
      }
    }
    expect(circleRadii).toHaveLength(2);
    expect(circleRadii.some((r) => Math.abs(r - 2.6) < 0.05)).toBe(true);
    expect(circleRadii.some((r) => Math.abs(r - 3.0) < 0.05)).toBe(true);
    expect(circleRadii.some((r) => r > 4.0)).toBe(false);
  });

  it('handles 180° Hem (strokesCount = 2, BD_hem = 1.6*t), Bead/Louver CWEF/CBEF, Conical Bend, and Cutout Across Bend', async () => {
    // 1. Hem 180°
    const { manifest: hemM } = await unfoldFixtureViaWebWasm('hem_180.step');
    const hemP = hemM.uniqueParts[0];
    expect(hemP.unfoldSuccess).toBe(true);
    expect(hemP.meta.effectiveBendStrokes).toBe(2);
    expect(hemP.meta.bendGroups[0].strokesCount).toBe(2);
    expect(Math.abs((hemP.flatHeightMm ?? 0) - 94.8)).toBeLessThanOrEqual(0.15);

    // 2. Closed Bead (CBEF = 0 -> FORMING_MARK) & Open Louver (CBEF > 0 -> slit on Layer 0)
    const { manifest: formM, vfs: formVfs } = await unfoldFixtureViaWebWasm('bead_and_louver.step');
    const formP = formM.uniqueParts[0];
    expect(formP.unfoldSuccess).toBe(true);
    expect(formP.meta.formingFeatureCount).toBeGreaterThanOrEqual(2);
    expect(formP.meta.dfmWarnings.some((w) => w.code === 'FORMING_FEATURE_SUPPRESSED')).toBe(true);
    expect(Math.abs((formP.flatWidthMm ?? 0) - 160.0)).toBeLessThanOrEqual(0.15);
    expect(Math.abs((formP.flatHeightMm ?? 0) - 100.0)).toBeLessThanOrEqual(0.15);
    const beadAnnotDxf = await formVfs.readTextFile(formP.annotatedDxfPath!);
    expect(beadAnnotDxf).toContain('FORMING_MARK');

    // 3. Conical Frustum Sector (STEP_CONE)
    const { manifest: coneM } = await unfoldFixtureViaWebWasm('conical_frustum.step');
    const coneP = coneM.uniqueParts[0];
    expect(coneP.unfoldSuccess).toBe(true);
    expect(coneP.meta.bendGroups.some((bg) => bg.direction === 'STEP_CONE')).toBe(true);

    // 4. Cutout Slicing Across 90° Bend -> 1 merged collinear press-brake stroke + closed UV hole
    const { manifest: cutM, vfs: cutVfs } = await unfoldFixtureViaWebWasm('cutout_across_bend.step');
    const cutP = cutM.uniqueParts[0];
    expect(cutP.unfoldSuccess).toBe(true);
    expect(cutP.meta.effectiveBendStrokes).toBe(1);
    expect(cutP.meta.bendGroups[0].activeLengthMm).toBeLessThan(cutP.meta.bendGroups[0].spanLengthMm - 15);
    const cutCleanDxf = await cutVfs.readTextFile(cutP.cleanCutDxfPath!);
    const cutConv = await convertDxfContent(cutCleanDxf, { filename: 'cutout_across_bend.dxf' });
    expect(cutConv.success).toBe(true);
    expect(cutConv.json?.items).toHaveLength(1);
  });

  it('auto-rips shortest vertical corner weld seams on 5-sided closed box with zero 2D overlap and flags Duflou collision & imperial inch scaling', async () => {
    // 1. 5-sided closed box -> Spanning tree rips 4 vertical corners, 0 self-overlap, exact 243.20 x 203.20 mm cross
    const { manifest: boxM, vfs: boxVfs } = await unfoldFixtureViaWebWasm('closed_box_autorip.step');
    const boxP = boxM.uniqueParts[0];
    expect(boxP.unfoldSuccess).toBe(true);
    expect(boxP.meta.autoRippedSeamCount).toBe(4);
    expect(boxP.meta.effectiveBendStrokes).toBe(4);
    expect(boxP.meta.dfmWarnings.some((w) => w.code === 'AUTO_RIPPED_CLOSED_CORNER')).toBe(true);
    expect(Math.abs((boxP.flatWidthMm ?? 0) - 243.2)).toBeLessThanOrEqual(0.15);
    expect(Math.abs((boxP.flatHeightMm ?? 0) - 203.2)).toBeLessThanOrEqual(0.15);

    const boxDxf = await boxVfs.readTextFile(boxP.cleanCutDxfPath!);
    const boxConv = await convertDxfContent(boxDxf, { filename: 'closed_box.dxf' });
    expect(boxConv.success).toBe(true);
    expect(boxConv.json?.items).toHaveLength(1);

    // 2. Deep narrow U-channel -> Duflou Foil collision + Hole near bend distortion
    const { manifest: colM } = await unfoldFixtureViaWebWasm('u_channel_collision.step');
    const colP = colM.uniqueParts[0];
    expect(colP.unfoldSuccess).toBe(true);
    expect(colP.meta.dfmWarnings.some((w) => w.code === 'POTENTIAL_PRESS_BRAKE_COLLISION')).toBe(true);
    expect(colP.meta.dfmWarnings.some((w) => w.code === 'HOLE_NEAR_BEND_DISTORTION')).toBe(true);

    // 3. Imperial INCH STEP unit scaling (4 x 2 in -> 101.6 x 50.8 mm) & grain lock
    const { manifest: inchM } = await unfoldFixtureViaWebWasm('imperial_inch_plate.step', {
      hasDirectionalSurface: true,
    });
    expect(inchM.unitScaleToMm).toBeCloseTo(25.4, 2);
    const inchP = inchM.uniqueParts[0];
    expect(inchP.unfoldSuccess).toBe(true);
    expect(inchP.meta.lockMirrorInNesting).toBe(true);
    expect(Math.abs((inchP.flatWidthMm ?? 0) - 101.6)).toBeLessThanOrEqual(0.05);
    expect(Math.abs((inchP.flatHeightMm ?? 0) - 50.8)).toBeLessThanOrEqual(0.05);
  });

  it('enforces 80 MB Web STEP ceiling, rejects corrupt non-STEP files, and matches canonicalGeometryHash respecting L/R chirality', async () => {
    const fakeLargeFiles = {
      readBinaryFile: vi.fn(async () => ({ byteLength: MAX_WEB_STEP_BYTES + 1024 } as unknown as Uint8Array)),
    } as unknown as WebFileService;
    const webCompute = new WebComputeService(fakeLargeFiles);

    await expect(
      webCompute.unfoldStepAssembly(buildStepRequest('vfs://workspace/huge.step', 'huge.step')),
    ).rejects.toThrow(/80 MB/);

    const vfs = new WebFileService({ disableIndexedDb: true });
    const badPath = await vfs.ingestTextFile('fake.step', 'NOT A STEP FILE AT ALL');
    const realCompute = new WebComputeService(vfs);
    await expect(
      realCompute.unfoldStepAssembly(buildStepRequest(badPath, 'fake.step')),
    ).rejects.toThrow(/ISO-10303-21/);

    // Verify findDuplicatePartsByGeometryHash separates 'left' from 'right' chiral hashes
    const querySpy = vi.spyOn(dbConn, 'query').mockResolvedValue([
      {
        quote_number: 'BG-2026-0091',
        created_at: '2026-12-01T10:00:00Z',
        company_name: 'Cơ Khí Minh Phát',
        data: JSON.stringify({
          parts: [
            {
              name: 'Bracket_L',
              quantity: 12,
              unitFabricationCost: 48_500,
              sheetMetalMeta: {
                canonicalGeometryHash: 'shsp_hash_bracket_lr_01',
                chirality: 'left',
              },
            },
          ],
        }),
      },
    ]);

    try {
      const leftMatches = await findDuplicatePartsByGeometryHash('shsp_hash_bracket_lr_01', 'left');
      expect(leftMatches).toHaveLength(1);
      expect(leftMatches[0].quoteNumber).toBe('BG-2026-0091');
      expect(leftMatches[0].unitPrice).toBe(48_500);

      const rightMatches = await findDuplicatePartsByGeometryHash('shsp_hash_bracket_lr_01', 'right');
      expect(rightMatches).toHaveLength(0);
    } finally {
      querySpy.mockRestore();
    }
  });

  it('wires Desktop TauriPlatform compute & 3D binary reader IPC commands cleanly', async () => {
    const invoked: Array<{ cmd: string; args: unknown }> = [];
    tauriCoreMocks.invoke.mockImplementation(async (cmd: string, args?: unknown) => {
      invoked.push({ cmd, args });
      if (cmd === 'is_step_unfold_available') return true;
      if (cmd === 'resolve_or_materialize_vfs_path') return 'C:\\Temp\\synced_bracket.step';
      if (cmd === 'unfold_step_assembly') {
        const req = (args as { request: StepUnfoldRequest }).request;
        return {
          requestId: req.requestId,
          sourceFileName: req.displayFileName,
          unitScaleToMm: 1,
          totalRawOccurrences: 1,
          uniqueParts: [],
          elapsedMs: 12,
        } satisfies StepUnfoldManifest;
      }
      if (cmd === 'read_step_or_glb_bytes') {
        return [0x67, 0x6c, 0x54, 0x46, 0x02, 0x00, 0x00, 0x00];
      }
      return null;
    });

    try {
      const desktop = createTauriPlatform();
      expect(await desktop.compute.isStepUnfoldAvailable()).toBe(true);

      const out = await desktop.compute.unfoldStepAssembly(
        buildStepRequest('vfs://workspace/abc/synced_bracket.step', 'synced_bracket.step'),
      );
      expect(out.sourceFileName).toBe('synced_bracket.step');

      const unfoldCall = invoked.find((c) => c.cmd === 'unfold_step_assembly');
      expect((unfoldCall?.args as { request: StepUnfoldRequest }).request.stepFilePath).toBe(
        'C:\\Temp\\synced_bracket.step',
      );

      const glbBytes = await desktop.files.readBinaryFile('C:\\Temp\\P001.preview.glb');
      expect(new TextDecoder().decode(glbBytes.subarray(0, 4))).toBe('glTF');
      expect(invoked.some((c) => c.cmd === 'read_step_or_glb_bytes')).toBe(true);
    } finally {
      tauriCoreMocks.invoke.mockReset();
    }
  });

  it('maintains Native <-> WASM parity on NURBS B-spline brackets, overhanging-hem holes, mixed conical bends, 35° rotated Minimum OBB, GLB AUTO_RIP_SEAM, and Vietnamese UTF-8 CLI paths', async () => {
    // 1. NURBS-converted 90° L-bracket -> recovers exact cylindrical bend (140.0 x 106.6 mm, 1 stroke)
    const { manifest: nurbsWasm } = await unfoldFixtureViaWebWasm('nurbs_l_bracket_90deg.step');
    const nurbsCli = unfoldFixtureViaNativeCli('nurbs_l_bracket_90deg.step');
    expect(nurbsWasm.uniqueParts[0].unfoldSuccess).toBe(true);
    expect(nurbsWasm.uniqueParts[0].meta.effectiveBendStrokes).toBe(1);
    expect(Math.abs((nurbsWasm.uniqueParts[0].flatWidthMm ?? 0) - 140.0)).toBeLessThanOrEqual(0.1);
    expect(Math.abs((nurbsWasm.uniqueParts[0].flatHeightMm ?? 0) - 106.6)).toBeLessThanOrEqual(0.1);
    expect(
      Math.abs((nurbsWasm.uniqueParts[0].flatHeightMm ?? 0) - (nurbsCli.uniqueParts[0].flatHeightMm ?? 0)),
    ).toBeLessThanOrEqual(0.01);

    // 2. Through-hole under overhanging Hem 180° lip -> preserved on Layer 0 (NOT misclassified as EMBOSS)
    const { manifest: hemHoleM, vfs: hemHoleVfs } = await unfoldFixtureViaWebWasm('hem_180_overhang_hole.step');
    expect(hemHoleM.uniqueParts[0].unfoldSuccess).toBe(true);
    expect(hemHoleM.uniqueParts[0].meta.formingFeatureCount).toBe(0);
    const hemHoleCleanDxf = await hemHoleVfs.readTextFile(hemHoleM.uniqueParts[0].cleanCutDxfPath!);
    expect(hemHoleCleanDxf).toContain('\n0\nCIRCLE\n8\n0\n');

    // 3. Mixed Planar + Conical Bend + Planar -> continuous unrolled blank with >= 9 STEP_CONE bumps (<= 10°/bump)
    const { manifest: mixedConeWasm } = await unfoldFixtureViaWebWasm('planar_cone_planar.step');
    const mixedConeCli = unfoldFixtureViaNativeCli('planar_cone_planar.step');
    const mcp = mixedConeWasm.uniqueParts[0];
    expect(mcp.unfoldSuccess).toBe(true);
    expect(mcp.meta.bendGroups[0].direction).toBe('STEP_CONE');
    expect(mcp.meta.bendGroups[0].strokesCount).toBeGreaterThanOrEqual(9);
    expect(mcp.meta.netAreaMm2).toBeGreaterThanOrEqual(7200);
    expect(Math.abs((mcp.flatWidthMm ?? 0) - (mixedConeCli.uniqueParts[0].flatWidthMm ?? 0))).toBeLessThanOrEqual(0.05);

    // 4. 35°-rotated 3D plate -> Rotating Calipers Minimum OBB yields crisp 100.0 x 50.0 mm
    const { manifest: rotWasm } = await unfoldFixtureViaWebWasm('rotated_plate_35deg.step', {
      hasDirectionalSurface: true,
    });
    const rotCli = unfoldFixtureViaNativeCli('rotated_plate_35deg.step', {
      hasDirectionalSurface: true,
    });
    expect(Math.abs((rotWasm.uniqueParts[0].flatWidthMm ?? 0) - 100.0)).toBeLessThanOrEqual(0.05);
    expect(Math.abs((rotWasm.uniqueParts[0].flatHeightMm ?? 0) - 50.0)).toBeLessThanOrEqual(0.05);
    expect(Math.abs((rotCli.uniqueParts[0].flatWidthMm ?? 0) - 100.0)).toBeLessThanOrEqual(0.05);
    expect(Math.abs((rotCli.uniqueParts[0].flatHeightMm ?? 0) - 50.0)).toBeLessThanOrEqual(0.05);

    // 5. 5-sided closed box -> AUTO_RIP_SEAM material in binary .preview.glb & #f43f5e seam lines in SVG thumbnail
    const { manifest: boxM, vfs: boxVfs } = await unfoldFixtureViaWebWasm('closed_box_autorip.step');
    const boxGlb = await boxVfs.readBinaryFile(boxM.uniqueParts[0].previewMeshGlbPath!);
    expect(new TextDecoder('latin1').decode(boxGlb)).toContain('AUTO_RIP_SEAM');
    const thumbB64 = (boxM.uniqueParts[0].meta.isometricThumbDataUrl ?? '').replace(
      /^data:image\/svg\+xml;base64,/,
      '',
    );
    expect(Buffer.from(thumbB64, 'base64').toString('utf-8')).toContain('#f43f5e');

    // 6. Native CLI with Vietnamese Unicode folder & filename on Windows
    const vnStage = fs.mkdtempSync(path.join(os.tmpdir(), 'scq-vn-Tủ_điện-'));
    const vnStep = path.join(vnStage, 'Vách_trái_90độ.step');
    const vnOut = path.join(vnStage, 'out_phôi_2D');
    fs.mkdirSync(vnOut, { recursive: true });
    fs.copyFileSync(path.join(FIXTURES_DIR, 'l_bracket_90deg.step'), vnStep);
    const vnReqPath = path.join(vnStage, 'yêu_cầu.json');
    fs.writeFileSync(
      vnReqPath,
      JSON.stringify(buildStepRequest(vnStep, 'Vách_trái_90độ.step'), null, 2),
      'utf-8',
    );
    execFileSync(NATIVE_CLI_EXE, ['--request', vnReqPath, '--output-dir', vnOut], {
      stdio: 'pipe',
      timeout: 60_000,
    });
    const vnManifest = JSON.parse(fs.readFileSync(path.join(vnOut, 'manifest.json'), 'utf-8')) as StepUnfoldManifest;
    expect(vnManifest.uniqueParts[0].unfoldSuccess).toBe(true);
    expect(fs.existsSync(vnManifest.uniqueParts[0].cleanCutDxfPath!)).toBe(true);
  }, 45_000);
});
