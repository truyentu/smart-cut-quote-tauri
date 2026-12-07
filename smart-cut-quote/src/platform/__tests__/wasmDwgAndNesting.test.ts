import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mapWasmNestingToDesktopOutput, type RawWasmNestingResult } from '../web/wasmOutputMapper';
import { WebComputeService } from '../web/WebComputeService';
import type { IExtendedFileService } from '../types';
import { buildExteriorMap, injectHolesIntoSvg } from '../../lib/svgHoleInjector';
import {
  buildNestingSheetDxf,
  extractRawPartEntitiesFromDxfContent,
  NESTING_CAM_LAYERS,
  type RawPartEntity,
} from '../../services/nestingDxfExportService';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const wasmDir = path.resolve(testDir, '../../../public/wasm');
const dwgFixturePath = path.resolve(testDir, '../../../../dwg_test/khuon9.DWG');
const bench1Dir = path.resolve(testDir, '../../../../debug_output/nesting-benchmark-cncnesting');

describe('Compiled smart-cut-wasm Integration (Real AutoCAD .DWG + Sparrow Nesting)', () => {
  it('loads smart_cut_wasm_bg.wasm, converts real AutoCAD khuon9.DWG in memory, and runs Sparrow custom-sheet nesting', async () => {
    const jsGlueUrl = pathToFileURL(path.join(wasmDir, 'smart_cut_wasm.js')).href;
    const wasmBytes = fs.readFileSync(path.join(wasmDir, 'smart_cut_wasm_bg.wasm'));

    const wasmMod = (await import(/* @vite-ignore */ jsGlueUrl)) as {
      default: (input: { module_or_path: Uint8Array } | Uint8Array) => Promise<unknown>;
      convert_dwg_to_dxf_wasm: (bytes: Uint8Array, targetVersion?: string, audit?: boolean) => string;
      run_nesting_wasm: (jsonInput: string, configJson: string) => string;
    };

    await wasmMod.default({ module_or_path: wasmBytes });

    // 1. Real AutoCAD .DWG -> UTF-8 .DXF conversion in WebAssembly
    const dwgBytes = new Uint8Array(fs.readFileSync(dwgFixturePath));
    const dxfOutput = wasmMod.convert_dwg_to_dxf_wasm(dwgBytes, 'ACAD2018', true);
    expect(dxfOutput.length).toBeGreaterThan(1000);
    expect(dxfOutput).toContain('SECTION');
    expect(dxfOutput).toContain('ENTITIES');
    expect(dxfOutput).toContain('EOF');

    // 2. Real Sparrow + jagua-rs Nesting with custom sheet 1250 x 2000 mm in WebAssembly
    const problem = {
      name: 'wasm_smoke_job',
      strip_height: 1250,
      items: [
        {
          id: 0,
          demand: 4,
          dxf: 'plate_200x100.dxf',
          allowed_orientations: [0, 90, 180, 270],
          shape: {
            type: 'simple_polygon',
            data: [
              [0, 0],
              [200, 0],
              [200, 100],
              [0, 100],
            ],
          },
        },
      ],
    };

    const config = {
      time_limit: 2,
      use_early_termination: true,
      n_workers: 1,
      mode: 'quick',
      part_spacing: 5,
      sheet_margin: 5,
      multi_bin: {
        max_sheet_width: 2000,
        max_sheet_height: 1250,
      },
    };

    const rawJson = wasmMod.run_nesting_wasm(JSON.stringify(problem), JSON.stringify(config));
    const parsed = JSON.parse(rawJson) as RawWasmNestingResult;
    const mapped = mapWasmNestingToDesktopOutput(parsed, 'wasm_smoke_job', 4);

    expect(mapped.total_items_placed).toBe(4);
    expect(mapped.utilization).toBeGreaterThan(0);
    expect(mapped.utilization).toBeLessThanOrEqual(1);
    expect(mapped.svg_string).toContain('<svg');
    expect(mapped.multi_bin_result?.total_sheets).toBe(1);
  }, 30_000);

  it('forwards enable_pre_pairing flag through WebComputeService and returns paired_items_count + shared_cut_length_mm', async () => {
    const compute = new WebComputeService({} as IExtendedFileService);
    const problem = {
      name: 'l_bracket_pre_pairing_check',
      strip_height: 1220,
      items: [
        {
          id: 0,
          demand: 4,
          allowed_orientations: [0, 90, 180, 270],
          shape: {
            type: 'simple_polygon',
            data: [[0, 0], [500, 0], [500, 300], [0, 300]],
          },
        },
        {
          id: 1,
          demand: 12,
          allowed_orientations: [0, 90, 180, 270],
          shape: {
            type: 'simple_polygon',
            data: [[0, 0], [320, 0], [320, 75], [85, 75], [85, 240], [0, 240]],
          },
        },
      ],
    };

    const baseInput = {
      json_input: JSON.stringify(problem),
      time_limit: 1,
      seed: 42,
      use_early_termination: true,
      mode: 'quick',
      part_spacing: 2,
      sheet_margin: 5,
      rotation_mode: 'auto',
      multi_bin: { max_sheet_width: 2440, max_sheet_height: 1220 },
    };

    const pairedOut = await compute.runNestingIntegrated<
      Record<string, unknown>,
      ReturnType<typeof mapWasmNestingToDesktopOutput>
    >({ ...baseInput, enable_pre_pairing: true });
    expect(pairedOut.total_items_placed).toBe(16);
    expect(pairedOut.paired_items_count).toBe(12);
    expect(pairedOut.shared_cut_length_mm ?? 0).toBeGreaterThan(500);
    expect(pairedOut.layouts.every((p) => !p.reflected)).toBe(true);

    const unpairedOut = await compute.runNestingIntegrated<
      Record<string, unknown>,
      ReturnType<typeof mapWasmNestingToDesktopOutput>
    >({ ...baseInput, enable_pre_pairing: false });
    expect(unpairedOut.total_items_placed).toBe(16);
    expect(unpairedOut.paired_items_count).toBeUndefined();
    expect(unpairedOut.layouts.every((p) => !p.reflected)).toBe(true);
  }, 30_000);

  it('runs real Benchmark 1 (13 DXFs, 310 pcs) through WASM -> SVG hole injection -> verified 4-layer CAM DXF export', async () => {
    const manifestPath = path.join(bench1Dir, 'benchmark_manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      benchmark1: { parts: Array<{ name: string; file: string; qty: number }> };
    };

    const partGeomById = new Map<number, RawPartEntity[]>();
    const holesMap = new Map<number, [number, number][][]>();
    const items: Array<Record<string, unknown>> = [];

    manifest.benchmark1.parts.forEach((part, idx) => {
      const dxfText = fs.readFileSync(part.file, 'utf8');
      const rawEntities = extractRawPartEntitiesFromDxfContent(dxfText);
      expect(rawEntities.length).toBeGreaterThan(0);
      partGeomById.set(idx, rawEntities);

      const outerPoly = rawEntities.find((e) => e.role === 'outer' && e.type === 'POLYLINE');
      expect(outerPoly && outerPoly.type === 'POLYLINE').toBe(true);
      const outer = (outerPoly as Extract<RawPartEntity, { type: 'POLYLINE' }>).vertices.map(
        (v) => [v.x, v.y] as [number, number]
      );
      const inner = rawEntities
        .filter((e): e is Extract<RawPartEntity, { type: 'CIRCLE' }> => e.role === 'inner' && e.type === 'CIRCLE')
        .map((c) =>
          Array.from({ length: 32 }, (_, k) => {
            const a = (k / 32) * Math.PI * 2;
            return [c.center.x + c.radius * Math.cos(a), c.center.y + c.radius * Math.sin(a)] as [number, number];
          })
        );
      if (inner.length > 0) holesMap.set(idx, inner);

      items.push({
        id: idx,
        demand: part.qty,
        dxf: `${part.name}.dxf`,
        allowed_orientations: [0, 90, 180, 270],
        shape: inner.length > 0 ? { type: 'polygon', data: { outer, inner } } : { type: 'simple_polygon', data: outer },
      });
    });

    const problemJson = JSON.stringify({ name: 'bench1_e2e', strip_height: 1510, items });
    const compute = new WebComputeService({} as IExtendedFileService);
    const mapped = await compute.runNestingIntegrated<
      Record<string, unknown>,
      ReturnType<typeof mapWasmNestingToDesktopOutput>
    >({
      json_input: problemJson,
      time_limit: 1,
      seed: 42,
      use_early_termination: true,
      mode: 'quick',
      part_spacing: 2,
      rotation_mode: 'auto',
      enable_part_in_hole: true,
      enable_hybrid_rect: true,
      enable_pre_pairing: true,
      multi_bin: { max_sheet_width: 3000, max_sheet_height: 1510 },
    });

    expect(mapped.total_items_placed).toBe(310);
    expect(mapped.multi_bin_result?.total_sheets).toBe(1);
    expect(mapped.utilization).toBeGreaterThanOrEqual(0.85);
    expect(mapped.paired_items_count).toBe(18);
    expect(mapped.shared_cut_length_mm ?? 0).toBeGreaterThan(20_000);
    expect(mapped.layouts.every((p) => !p.reflected)).toBe(true);
    const holeKids = mapped.layouts.filter((p) => p.nested_in_hole_of !== undefined);
    expect(holeKids.length).toBe(24);

    // Verify SVG hole injection keeps host holes BEHIND <g id="hole_children"> and child holes AFTER it
    const exteriorMap = buildExteriorMap(problemJson);
    const uiPlacements = mapped.layouts.map((l) => ({
      itemId: l.item_id,
      x: l.position_x,
      y: l.position_y,
      rotation: l.rotation_degrees,
      reflected: l.reflected,
      extTransform: l.ext_transform,
      nestedInHoleOf: l.nested_in_hole_of,
    }));
    const injectedSvg = injectHolesIntoSvg(mapped.svg_string, holesMap, uiPlacements, exteriorMap);
    const hostHolesIdx = injectedSvg.indexOf('<g class="nesting-holes">');
    const holeChildrenIdx = injectedSvg.indexOf('<g id="hole_children">');
    const childHolesIdx = injectedSvg.indexOf('<g class="nesting-child-holes">');
    expect(hostHolesIdx).toBeGreaterThan(-1);
    expect(holeChildrenIdx).toBeGreaterThan(hostHolesIdx);
    expect(childHolesIdx).toBeGreaterThan(holeChildrenIdx);

    // Verify true-geometry CAM DXF export with ext_transform=true (including 18 paired abc-011 triangles & 24 hole kids)
    const bin0 = mapped.multi_bin_result!.bins[0];
    const builtDxf = buildNestingSheetDxf(
      {
        sheetName: 'Bench1_Sheet_1',
        sheetWidth: bin0.max_width,
        sheetHeight: bin0.height,
        widthUsed: bin0.width_used,
        usableRemnantWidth: bin0.usable_remnant_width,
        placements: bin0.placed_items.map((bp) => ({
          itemId: bp.item_id,
          x: bp.x,
          y: bp.y,
          rotation: bp.rotation_degrees,
          reflected: bp.reflected,
          extTransform: bp.ext_transform,
          nestedInHoleOf: bp.nested_in_hole_of,
        })),
      },
      partGeomById
    );
    expect(builtDxf.countsByLayer[NESTING_CAM_LAYERS.SHEET_BORDER]).toBe(1);
    expect(builtDxf.countsByLayer[NESTING_CAM_LAYERS.REMNANT_CUT]).toBe(1);
    expect(builtDxf.countsByLayer[NESTING_CAM_LAYERS.CUT_OUTER]).toBe(310 - 24);
    expect(builtDxf.countsByLayer[NESTING_CAM_LAYERS.CUT_INNER]).toBeGreaterThan(24);
    // Every exported entity point must lie strictly within sheet bounds [0, 3000] x [0, 1510]
    for (const e of builtDxf.entities) {
      if (e.type === 'POLYLINE') {
        for (const v of e.vertices) {
          expect(v.x).toBeGreaterThanOrEqual(-0.1);
          expect(v.x).toBeLessThanOrEqual(3000.1);
          expect(v.y).toBeGreaterThanOrEqual(-0.1);
          expect(v.y).toBeLessThanOrEqual(1510.1);
        }
      } else if (e.type === 'CIRCLE') {
        expect(e.center.x - e.radius).toBeGreaterThanOrEqual(-0.1);
        expect(e.center.x + e.radius).toBeLessThanOrEqual(3000.1);
        expect(e.center.y - e.radius).toBeGreaterThanOrEqual(-0.1);
        expect(e.center.y + e.radius).toBeLessThanOrEqual(1510.1);
      }
    }
  }, 30_000);

  it('runs real Benchmark 2 (ruot_ga_coi_141.dxf, 250 concave V-chevrons) on 1 single sheet via Phase 2 lattice WASM + CAM DXF export', async () => {
    const dxfPath = path.join(bench1Dir, 'dxf_bench2', 'ruot_ga_coi_141.dxf');
    expect(fs.existsSync(dxfPath)).toBe(true);
    const dxfText = fs.readFileSync(dxfPath, 'utf8');
    const rawEntities = extractRawPartEntitiesFromDxfContent(dxfText);
    const outerEntity = rawEntities.find((e) => e.type === 'POLYLINE');
    expect(outerEntity && outerEntity.type === 'POLYLINE').toBe(true);
    const outer =
      outerEntity && outerEntity.type === 'POLYLINE'
        ? outerEntity.vertices.map((v) => [v.x, v.y])
        : [];
    expect(outer.length).toBeGreaterThanOrEqual(10);

    const compute = new WebComputeService({} as IExtendedFileService);
    const problem = {
      name: 'bench2_v_chevron_250',
      strip_height: 1510,
      items: [
        {
          id: 0,
          demand: 250,
          dxf: 'ruot_ga_coi_141.dxf',
          shape: { type: 'simple_polygon', data: outer },
        },
      ],
    };

    const out = await compute.runNestingIntegrated<
      Record<string, unknown>,
      ReturnType<typeof mapWasmNestingToDesktopOutput>
    >({
      json_input: JSON.stringify(problem),
      time_limit: 5,
      seed: 42,
      use_early_termination: true,
      mode: 'quick',
      part_spacing: 2,
      sheet_margin: 0,
      rotation_mode: 'auto',
      enable_part_in_hole: true,
      enable_hybrid_rect: true,
      enable_pre_pairing: true,
      multi_bin: { max_sheet_width: 3000, max_sheet_height: 1510 },
    });

    expect(out.solver_used).toBe('concave_lattice_wasm');
    expect(out.total_items_placed).toBe(250);
    expect(out.unplaced_item_ids).toHaveLength(0);
    expect(out.multi_bin_result?.total_sheets).toBe(1);
    expect(out.utilization).toBeGreaterThanOrEqual(0.72);
    expect(out.layouts.every((p) => !p.reflected)).toBe(true);

    const bin0 = out.multi_bin_result!.bins[0];
    const partGeomById = new Map<number, RawPartEntity[]>([[0, rawEntities]]);
    const builtDxf = buildNestingSheetDxf(
      {
        sheetName: 'Bench2_Sheet_1',
        sheetWidth: bin0.max_width,
        sheetHeight: bin0.height,
        widthUsed: bin0.width_used,
        usableRemnantWidth: bin0.usable_remnant_width,
        placements: bin0.placed_items.map((bp) => ({
          itemId: bp.item_id,
          x: bp.x,
          y: bp.y,
          rotation: bp.rotation_degrees,
          reflected: bp.reflected,
          extTransform: bp.ext_transform,
          nestedInHoleOf: bp.nested_in_hole_of,
        })),
      },
      partGeomById
    );
    expect(builtDxf.countsByLayer[NESTING_CAM_LAYERS.SHEET_BORDER]).toBe(1);
    expect(builtDxf.countsByLayer[NESTING_CAM_LAYERS.CUT_OUTER]).toBe(250);
    for (const e of builtDxf.entities) {
      if (e.type === 'POLYLINE') {
        for (const v of e.vertices) {
          expect(v.x).toBeGreaterThanOrEqual(-0.1);
          expect(v.x).toBeLessThanOrEqual(3000.1);
          expect(v.y).toBeGreaterThanOrEqual(-0.1);
          expect(v.y).toBeLessThanOrEqual(1510.1);
        }
      }
    }
  }, 30_000);

  it('runs real Benchmark 1 with Phase 3 opt-in Common-Line (gap=0) -> >=89% util -> deduplicated CUT_COMMON CAM DXF with 0 duplicate segments', async () => {
    const manifestPath = path.join(bench1Dir, 'benchmark_manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      benchmark1: { parts: Array<{ name: string; file: string; qty: number }> };
    };

    const partGeomById = new Map<number, RawPartEntity[]>();
    const holesMap = new Map<number, [number, number][][]>();
    const items: Array<Record<string, unknown>> = [];

    manifest.benchmark1.parts.forEach((part, idx) => {
      const dxfText = fs.readFileSync(part.file, 'utf8');
      const rawEntities = extractRawPartEntitiesFromDxfContent(dxfText);
      partGeomById.set(idx, rawEntities);

      const outerPoly = rawEntities.find((e) => e.role === 'outer' && e.type === 'POLYLINE');
      const outer = (outerPoly as Extract<RawPartEntity, { type: 'POLYLINE' }>).vertices.map(
        (v) => [v.x, v.y] as [number, number]
      );
      const inner = rawEntities
        .filter((e): e is Extract<RawPartEntity, { type: 'CIRCLE' }> => e.role === 'inner' && e.type === 'CIRCLE')
        .map((c) =>
          Array.from({ length: 32 }, (_, k) => {
            const a = (k / 32) * Math.PI * 2;
            return [c.center.x + c.radius * Math.cos(a), c.center.y + c.radius * Math.sin(a)] as [number, number];
          })
        );
      if (inner.length > 0) holesMap.set(idx, inner);

      items.push({
        id: idx,
        demand: part.qty,
        dxf: `${part.name}.dxf`,
        allowed_orientations: [0, 90, 180, 270],
        shape: inner.length > 0 ? { type: 'polygon', data: { outer, inner } } : { type: 'simple_polygon', data: outer },
      });
    });

    const problemJson = JSON.stringify({ name: 'bench1_phase3_coedge', strip_height: 1510, items });
    const compute = new WebComputeService({} as IExtendedFileService);
    const mapped = await compute.runNestingIntegrated<
      Record<string, unknown>,
      ReturnType<typeof mapWasmNestingToDesktopOutput>
    >({
      json_input: problemJson,
      time_limit: 5,
      seed: 42,
      use_early_termination: true,
      mode: 'quick',
      part_spacing: 2,
      rotation_mode: 'auto',
      enable_part_in_hole: true,
      enable_hybrid_rect: true,
      enable_pre_pairing: true,
      enable_common_line: true,
      common_line_kerf_mm: 0,
      multi_bin: { max_sheet_width: 3000, max_sheet_height: 1510 },
    });

    expect(mapped.total_items_placed).toBe(310);
    expect(mapped.multi_bin_result?.total_sheets).toBe(1);
    expect(mapped.common_line_enabled).toBe(true);
    expect(mapped.utilization).toBeGreaterThanOrEqual(0.89);
    expect(mapped.shared_cut_length_mm ?? 0).toBeGreaterThan(20_000);
    expect(mapped.layouts.every((p) => !p.reflected)).toBe(true);
    expect(mapped.layouts.filter((p) => p.nested_in_hole_of !== undefined)).toHaveLength(24);
    expect(mapped.svg_string).toContain('<g id="common_line_cuts"');

    // Verify SVG hole injection keeps <g id="common_line_cuts"> rendered ON TOP of holes
    const exteriorMap = buildExteriorMap(problemJson);
    const uiPlacements = mapped.layouts.map((l) => ({
      itemId: l.item_id,
      x: l.position_x,
      y: l.position_y,
      rotation: l.rotation_degrees,
      reflected: l.reflected,
      extTransform: l.ext_transform,
      nestedInHoleOf: l.nested_in_hole_of,
    }));
    const injectedSvg = injectHolesIntoSvg(mapped.svg_string, holesMap, uiPlacements, exteriorMap);
    expect(injectedSvg.indexOf('<g id="common_line_cuts"')).toBeGreaterThan(
      injectedSvg.indexOf('<g class="nesting-child-holes">')
    );

    // Export deduplicated 5-layer CAM DXF and verify 0 duplicate overlapping straight segments!
    const bin0 = mapped.multi_bin_result!.bins[0];
    const builtDxf = buildNestingSheetDxf(
      {
        sheetName: 'Bench1_Phase3_CoEdge',
        sheetWidth: bin0.max_width,
        sheetHeight: bin0.height,
        widthUsed: bin0.width_used,
        usableRemnantWidth: bin0.usable_remnant_width,
        commonLineMode: 'deduplicated',
        commonLineKerfMm: 0,
        placements: bin0.placed_items.map((bp) => ({
          itemId: bp.item_id,
          x: bp.x,
          y: bp.y,
          rotation: bp.rotation_degrees,
          reflected: bp.reflected,
          extTransform: bp.ext_transform,
          nestedInHoleOf: bp.nested_in_hole_of,
        })),
      },
      partGeomById
    );

    expect(builtDxf.countsByLayer[NESTING_CAM_LAYERS.CUT_COMMON]).toBeGreaterThan(50);
    expect(builtDxf.deduplicationStats?.removedDuplicateLengthMm ?? 0).toBeGreaterThan(15_000);
    expect(builtDxf.document.layers?.layers.get('CUT_COMMON')?.color).toBe('#ff0000');

    // Independent geometry audit: extract every straight segment across CUT_OUTER U CUT_COMMON
    // and assert ZERO collinear overlapping duplicates (overlap >= 1.0mm within 0.04mm perp dist)
    type Seg = { x1: number; y1: number; x2: number; y2: number; ux: number; uy: number; layer: string };
    const segs: Seg[] = [];
    for (const ent of builtDxf.entities) {
      if (ent.layer !== NESTING_CAM_LAYERS.CUT_OUTER && ent.layer !== NESTING_CAM_LAYERS.CUT_COMMON) {
        continue;
      }
      const addSeg = (x1: number, y1: number, x2: number, y2: number) => {
        const len = Math.hypot(x2 - x1, y2 - y1);
        if (len < 1.0) return;
        let ux = (x2 - x1) / len;
        let uy = (y2 - y1) / len;
        if (ux < -1e-9 || (Math.abs(ux) <= 1e-9 && uy < 0)) {
          ux = -ux;
          uy = -uy;
        }
        segs.push({ x1, y1, x2, y2, ux, uy, layer: ent.layer });
      };
      if (ent.type === 'LINE') {
        addSeg(ent.start.x, ent.start.y, ent.end.x, ent.end.y);
      } else if (ent.type === 'POLYLINE') {
        const n = ent.closed ? ent.vertices.length : ent.vertices.length - 1;
        for (let i = 0; i < n; i++) {
          const a = ent.vertices[i];
          const b = ent.vertices[(i + 1) % ent.vertices.length];
          addSeg(a.x, a.y, b.x, b.y);
        }
      }
    }

    let duplicateOverlaps = 0;
    const overlapSamples: Array<{ ov: number; perp: number; aLayer: string; bLayer: string }> = [];
    for (let i = 0; i < segs.length; i++) {
      const a = segs[i];
      for (let j = i + 1; j < segs.length; j++) {
        const b = segs[j];
        if (Math.abs(a.ux * b.uy - a.uy * b.ux) > 0.003) continue;
        const ta0 = Math.min(a.x1 * a.ux + a.y1 * a.uy, a.x2 * a.ux + a.y2 * a.uy);
        const ta1 = Math.max(a.x1 * a.ux + a.y1 * a.uy, a.x2 * a.ux + a.y2 * a.uy);
        const tb0 = Math.min(b.x1 * a.ux + b.y1 * a.uy, b.x2 * a.ux + b.y2 * a.uy);
        const tb1 = Math.max(b.x1 * a.ux + b.y1 * a.uy, b.x2 * a.ux + b.y2 * a.uy);
        const ov = Math.min(ta1, tb1) - Math.max(ta0, tb0);
        if (ov < 1.0) continue;
        const nx = -a.uy;
        const ny = a.ux;
        const perp = Math.abs((b.x1 - a.x1) * nx + (b.y1 - a.y1) * ny);
        if (perp <= 0.04) {
          duplicateOverlaps++;
          if (overlapSamples.length < 10) {
            overlapSamples.push({
              ov: Number(ov.toFixed(2)),
              perp: Number(perp.toFixed(4)),
              aLayer: a.layer,
              bLayer: b.layer,
            });
          }
        }
      }
    }
    expect(duplicateOverlaps, JSON.stringify(overlapSamples)).toBe(0);
  }, 30_000);

  it('runs real smart-cut-wasm assorted_sheets: prioritizes 500x920 remnant before 1510x2440 standard fallback and reports shortage when fallback is off', async () => {
    const outer: [number, number][] = [
      [0, 0],
      [180, 0],
      [180, 399],
      [76, 399],
    ];
    for (let i = 1; i < 12; i++) {
      const ang = Math.PI / 2 + (i / 12) * (Math.PI / 2);
      outer.push([76 + 76 * Math.cos(ang), 323 + 76 * Math.sin(ang)]);
    }
    outer.push([0, 323]);

    const problemJson = JSON.stringify({
      name: 'wasm_assorted_remnant_500x920',
      strip_height: 1510,
      items: [
        {
          id: 0,
          demand: 15,
          dxf: 'CAD-bracket.dxf',
          allowed_orientations: [0, 90, 180, 270],
          shape: { type: 'simple_polygon', data: outer },
        },
      ],
    });

    const compute = new WebComputeService({} as IExtendedFileService);
    const withFallback = await compute.runNestingIntegrated<
      Record<string, unknown>,
      ReturnType<typeof mapWasmNestingToDesktopOutput>
    >({
      json_input: problemJson,
      time_limit: 5,
      seed: 42,
      use_early_termination: true,
      mode: 'quick',
      part_spacing: 5,
      sheet_margin: 10,
      rotation_mode: 'auto',
      multi_bin: {
        max_sheet_width: 2440,
        max_sheet_height: 1510,
        sheets: [
          {
            id: 'rem_500x920',
            width: 500,
            height: 920,
            quantity: 1,
            is_remnant: true,
          },
        ],
        allow_standard_fallback: true,
      },
    });

    expect(withFallback.solver_used).toBe('assorted_rectilinear');
    expect(withFallback.status).toBe('Complete');
    expect(withFallback.total_items_placed).toBe(15);
    expect(withFallback.unplaced_item_ids).toEqual([]);
    expect(withFallback.utilization).toBeGreaterThan(0);
    expect(withFallback.utilization).toBeLessThanOrEqual(1);
    expect(withFallback.multi_bin_result?.total_sheets).toBe(2);
    expect(withFallback.multi_bin_result?.remnant_sheets_used).toBe(1);

    const bin0 = withFallback.multi_bin_result!.bins[0];
    const bin1 = withFallback.multi_bin_result!.bins[1];
    expect(bin0.is_remnant).toBe(true);
    expect(bin0.max_width).toBeCloseTo(920, 1);
    expect(bin0.height).toBeCloseTo(500, 1);
    expect(bin0.placed_items.length).toBeGreaterThanOrEqual(4);
    expect(bin1.is_remnant).toBe(false);
    expect(bin1.max_width).toBeCloseTo(2440, 1);
    expect(bin1.height).toBeCloseTo(1510, 1);
    expect(bin0.placed_items.length + bin1.placed_items.length).toBe(15);
    expect(withFallback.svg_string).toContain('[Remnant]');

    const noFallback = await compute.runNestingIntegrated<
      Record<string, unknown>,
      ReturnType<typeof mapWasmNestingToDesktopOutput>
    >({
      json_input: problemJson,
      time_limit: 5,
      seed: 42,
      use_early_termination: true,
      mode: 'quick',
      part_spacing: 5,
      sheet_margin: 10,
      rotation_mode: 'auto',
      multi_bin: {
        max_sheet_width: 2440,
        max_sheet_height: 1510,
        sheets: [
          {
            id: 'rem_500x920_strict',
            width: 500,
            height: 920,
            quantity: 1,
            is_remnant: true,
          },
        ],
        allow_standard_fallback: false,
      },
    });

    expect(noFallback.status).toBe('Partial');
    expect(noFallback.multi_bin_result?.total_sheets).toBe(1);
    expect(noFallback.multi_bin_result?.bins[0].is_remnant).toBe(true);
    expect(noFallback.total_items_placed).toBeGreaterThanOrEqual(4);
    expect(noFallback.total_items_placed + noFallback.unplaced_item_ids.length).toBe(15);
    expect(noFallback.unplaced_item_ids.length).toBeGreaterThan(0);
  }, 30_000);
});
