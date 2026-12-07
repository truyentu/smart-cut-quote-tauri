import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import exifr from 'exifr';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CADEntity } from '../../../lib/dxf-editor/types';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { useQuoteStore } from '../../../stores/quoteStore';
import { asAnyCadEntity, asStoreCadEntity, getCadAuxDocument } from '../../../components/mini-cad/cadEntities';
import { inspectForgivingDxf } from '../../../components/mini-cad/forgivingDxfCodec';
import { preparePartDocument } from '../../../components/mini-cad/partDocument';
import { attachCadWorkspace, resetCadDrawing } from '../../../components/mini-cad/workspaceSession';
import { partitionCncCutInventory } from '../../../components/mini-cad/xlineRayGeometry';
import {
  A4_BOARD_LAYOUT,
  getAruco6x6Grid,
  type BoardLayoutSpec,
} from '../core/calibration/arucoDict';
import { applyExifOrientation } from '../core/calibration/browserImageLoader';
import { solveHomography, warpPerspective } from '../core/calibration/homography';
import { initCadSolver, isCadSolverReady } from '../core/cad-solver/planeGcsSolver';
import {
  DEFAULT_TRACE_PARAMS,
  type CirclePrimitive,
  type Point2D,
  type PolylinePrimitive,
  type RgbaImage,
} from '../core/types';
import { runPhotoTraceAsync } from '../worker/photoCadWorkerClient';
import { addPhotoItemToQuote } from '../bridge/photoCadQuoteBridge';
import { openPhotoItemInMiniCad } from '../bridge/photoCadMiniCadBridge';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SMARTCUT_ROOT = path.resolve(__dirname, '../../../..');
const PIC_DIR = path.resolve(SMARTCUT_ROOT, '..', 'pic');
const LAB_JPEG_JS = path.resolve(SMARTCUT_ROOT, '..', '..', 'photo-to-cad-lab', 'node_modules', 'jpeg-js');
const nodeRequire = createRequire(import.meta.url);

interface JpegJsModule {
  decode: (data: Buffer, opts: { useTArray: boolean; formatAsRGBA: boolean }) => {
    width: number;
    height: number;
    data: Uint8Array;
  };
}

async function loadWorkshopJpeg(filename: string): Promise<RgbaImage> {
  const fullPath = path.join(PIC_DIR, filename);
  const buf = fs.readFileSync(fullPath);
  const jpegJs = nodeRequire(LAB_JPEG_JS) as JpegJsModule;
  const decoded = jpegJs.decode(buf, { useTArray: true, formatAsRGBA: true });
  const raw: RgbaImage = {
    width: decoded.width,
    height: decoded.height,
    data: new Uint8ClampedArray(decoded.data),
    filename,
  };
  let orientation = 1;
  try {
    const parsed = await exifr.parse(buf, { pick: ['Orientation'] });
    if (typeof parsed?.Orientation === 'number') {
      orientation = parsed.Orientation;
    }
  } catch {
    // Keep default orientation = 1 if EXIF absent
  }
  return applyExifOrientation(raw, orientation);
}

function renderTiltedPlateOnBoard(opts: {
  layout: BoardLayoutSpec;
  plate: { cxMm: number; cyMm: number; widthMm: number; heightMm: number; holeDiaMm: number };
  tiltDstQuadPx: [Point2D, Point2D, Point2D, Point2D];
}): RgbaImage {
  const pxPerMm = 4;
  const bw = Math.round(opts.layout.widthMm * pxPerMm);
  const bh = Math.round(opts.layout.heightMm * pxPerMm);
  const data = new Uint8ClampedArray(bw * bh * 4);

  for (let i = 0; i < data.length; i += 4) {
    data[i] = 236;
    data[i + 1] = 236;
    data[i + 2] = 233;
    data[i + 3] = 255;
  }

  const fillRect = (x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number) => {
    const ix0 = Math.max(0, Math.round(x0));
    const iy0 = Math.max(0, Math.round(y0));
    const ix1 = Math.min(bw, Math.round(x1));
    const iy1 = Math.min(bh, Math.round(y1));
    for (let y = iy0; y < iy1; y++) {
      let idx = (y * bw + ix0) * 4;
      for (let x = ix0; x < ix1; x++, idx += 4) {
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
  };

  for (const m of opts.layout.markers) {
    const grid = getAruco6x6Grid(m.id);
    const cellMm = m.sizeMm / 6;
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        const v = grid[r][c] === 0 ? 15 : 244;
        const x0 = (m.topDownX0Mm + c * cellMm) * pxPerMm;
        const y0 = (m.topDownY0Mm + r * cellMm) * pxPerMm;
        fillRect(x0, y0, x0 + cellMm * pxPerMm, y0 + cellMm * pxPerMm, v, v, v);
      }
    }
  }

  const px0 = (opts.plate.cxMm - opts.plate.widthMm * 0.5) * pxPerMm;
  const py0 = (opts.plate.cyMm - opts.plate.heightMm * 0.5) * pxPerMm;
  const px1 = (opts.plate.cxMm + opts.plate.widthMm * 0.5) * pxPerMm;
  const py1 = (opts.plate.cyMm + opts.plate.heightMm * 0.5) * pxPerMm;
  fillRect(px0, py0, px1, py1, 32, 36, 42);

  const hcx = opts.plate.cxMm * pxPerMm;
  const hcy = opts.plate.cyMm * pxPerMm;
  const hr = (opts.plate.holeDiaMm * 0.5) * pxPerMm;
  const hr2 = hr * hr;
  for (let y = Math.floor(hcy - hr - 1); y <= Math.ceil(hcy + hr + 1); y++) {
    if (y < 0 || y >= bh) continue;
    for (let x = Math.floor(hcx - hr - 1); x <= Math.ceil(hcx + hr + 1); x++) {
      if (x < 0 || x >= bw) continue;
      const dx = x + 0.5 - hcx;
      const dy = y + 0.5 - hcy;
      if (dx * dx + dy * dy <= hr2) {
        const idx = (y * bw + x) * 4;
        data[idx] = 236;
        data[idx + 1] = 236;
        data[idx + 2] = 233;
        data[idx + 3] = 255;
      }
    }
  }

  const boardImg: RgbaImage = { width: bw, height: bh, data, filename: 'synthetic-aruco-a4.png' };
  const H = solveHomography(
    [
      { x: 0, y: 0 },
      { x: bw, y: 0 },
      { x: bw, y: bh },
      { x: 0, y: bh },
    ],
    opts.tiltDstQuadPx
  );
  return warpPerspective(boardImg, H, 1400, 1050, [188, 188, 184, 255]);
}

function extractCutEntitiesFromMap(map: Map<string, CADEntity>): CADEntity[] {
  const aux = getCadAuxDocument(map);
  const inv = partitionCncCutInventory(
    [...map.values()].map(asAnyCadEntity),
    aux.cncIntents,
    aux.blocks
  );
  return inv.cutEntities
    .filter((e) => ['LINE', 'CIRCLE', 'ARC', 'POLYLINE'].includes(e.type))
    .map(asStoreCadEntity);
}

describe('Photo-to-2D-CAD SmartCut Integration — Metrology & End-to-End Bridges', () => {
  beforeAll(async () => {
    const ready = await initCadSolver();
    expect(ready).toBe(true);
    expect(isCadSolverReady()).toBe(true);
  });

  beforeEach(() => {
    useQuoteStore.getState().resetQuote();
    resetCadDrawing();
  });

  it('recovers tilted synthetic ArUco A4 100 x 60 mm plate + Ø20 mm bore within ±0.40 mm via PlaneGCS', async () => {
    const img = renderTiltedPlateOnBoard({
      layout: A4_BOARD_LAYOUT,
      plate: { cxMm: 148.5, cyMm: 105, widthMm: 100, heightMm: 60, holeDiaMm: 20 },
      tiltDstQuadPx: [
        { x: 200, y: 120 },
        { x: 1185, y: 165 },
        { x: 1300, y: 930 },
        { x: 95, y: 880 },
      ],
    });

    const out = await runPhotoTraceAsync({
      image: img,
      calibration: {
        mode: 'aruco-auto',
        boardType: 'a4-board',
        thicknessMm: 0,
        cameraHeightMm: 500,
      },
      params: DEFAULT_TRACE_PARAMS,
    });

    expect(out.calibration.ok).toBe(true);
    expect(out.calibration.detectedMarkerIds).toEqual([0, 1, 2, 3]);
    expect(out.report.scaleStatus).toBe('calibrated-aruco');
    expect(out.report.designIntent?.solverUsed).toBe('planegcs');
    expect(Math.abs(out.report.widthMm - 100)).toBeLessThanOrEqual(0.4);
    expect(Math.abs(out.report.heightMm - 60)).toBeLessThanOrEqual(0.4);
    expect(out.report.holeCount).toBe(1);
    expect(Math.abs(out.report.holes[0].diameterMm - 20)).toBeLessThanOrEqual(0.4);

    const parsed = inspectForgivingDxf(out.dxfText);
    expect(parsed.ok).toBe(true);
    expect(parsed.framingError).toBe(false);
    expect(parsed.dxfMeta?.insunits).toBe(4);
  }, 20000);

  it('pic/002.jpg @ OD = 183.0 mm: RAW ID within 120.00 ± 0.50 mm, snapped ID = 120.00 mm, zero [STD] on OD, and commits cleanly to QuoteStore', async () => {
    const img = await loadWorkshopJpeg('002.jpg');

    const rawOut = await runPhotoTraceAsync({
      image: img,
      calibration: {
        mode: 'manual-reference',
        boardType: 'a4-board',
        thicknessMm: 12,
        cameraHeightMm: 450,
        referenceMm: 183.0,
        referenceAxis: 'width',
      },
      params: { ...DEFAULT_TRACE_PARAMS, roundStandardHoles: false },
    });

    expect(rawOut.report.scaleStatus).toBe('calibrated-manual');
    expect(rawOut.report.designIntent?.solverUsed).toBe('planegcs');
    expect(Math.abs(rawOut.report.widthMm - 183.0)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(rawOut.report.heightMm - 183.0)).toBeLessThanOrEqual(0.05);
    expect(rawOut.report.holeCount).toBe(1);
    expect(Math.abs(rawOut.report.holes[0].diameterMm - 120.0)).toBeLessThanOrEqual(0.5);

    const snappedOut = await runPhotoTraceAsync({
      image: img,
      calibration: {
        mode: 'manual-reference',
        boardType: 'a4-board',
        thicknessMm: 12,
        cameraHeightMm: 450,
        referenceMm: 183.0,
        referenceAxis: 'width',
      },
      params: { ...DEFAULT_TRACE_PARAMS, roundStandardHoles: true },
    });

    expect(Math.abs(snappedOut.report.widthMm - 183.0)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(snappedOut.report.holes[0].diameterMm - 120.0)).toBeLessThanOrEqual(0.05);
    const outer = snappedOut.primitives.find((p): p is CirclePrimitive => p.role === 'outer' && p.type === 'CIRCLE');
    expect(outer?.suggestedStdMm).toBeUndefined();
    expect(snappedOut.dxfText).not.toMatch(/Ø183[^\r\n]*\[STD/i);
    expect(snappedOut.dxfText).not.toMatch(/OD[^\r\n]*\[STD/i);

    const persistMock = vi.fn(async (reqId: string, content: string) => ({
      path: `managed/${reqId}.dxf`,
      content,
    }));
    const quoteRes = await addPhotoItemToQuote({
      output: snappedOut,
      partName: '002.jpg',
      quantity: 4,
      persistCopy: persistMock,
    });
    expect(quoteRes.addedIds).toHaveLength(1);
    const files = useQuoteStore.getState().files;
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe('002.dxf');
    expect(files[0].quantity).toBe(4);
    expect(files[0].hasOpenContours).toBe(false);
    expect(files[0].metadata?.pierceCount).toBe(2);
    expect(files[0].metadata?.dimensions.width).toBeCloseTo(183.0, 1);
  }, 30000);

  it('pic/004.jpg @ Width = 146.5 mm: H within 196.50 ± 0.60 mm, RAW Bore within 80.00 ± 0.60 mm, snapped Bore = 80.00 mm, 4 bolts + 2 slots -> QuoteStore', async () => {
    const img = await loadWorkshopJpeg('004.jpg');

    const rawOut = await runPhotoTraceAsync({
      image: img,
      calibration: {
        mode: 'manual-reference',
        boardType: 'a4-board',
        thicknessMm: 10,
        cameraHeightMm: 450,
        referenceMm: 146.5,
        referenceAxis: 'width',
      },
      params: { ...DEFAULT_TRACE_PARAMS, roundStandardHoles: false },
    });

    expect(rawOut.report.scaleStatus).toBe('calibrated-manual');
    expect(rawOut.report.designIntent?.solverUsed).toBe('planegcs');
    expect(Math.abs(rawOut.report.widthMm - 146.5)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(rawOut.report.heightMm - 196.5)).toBeLessThanOrEqual(0.6);
    expect(rawOut.report.holeCount).toBe(5);
    expect(rawOut.report.slotCount).toBe(2);
    const rawBore = rawOut.report.holes
      .filter((h) => h.kind === 'circle')
      .sort((a, b) => b.diameterMm - a.diameterMm)[0];
    expect(Math.abs(rawBore.diameterMm - 80.0)).toBeLessThanOrEqual(0.6);

    const snappedOut = await runPhotoTraceAsync({
      image: img,
      calibration: {
        mode: 'manual-reference',
        boardType: 'a4-board',
        thicknessMm: 10,
        cameraHeightMm: 450,
        referenceMm: 146.5,
        referenceAxis: 'width',
      },
      params: { ...DEFAULT_TRACE_PARAMS, roundStandardHoles: true },
    });

    const snappedBore = snappedOut.report.holes
      .filter((h) => h.kind === 'circle')
      .sort((a, b) => b.diameterMm - a.diameterMm)[0];
    expect(Math.abs(snappedBore.diameterMm - 80.0)).toBeLessThanOrEqual(0.05);

    const persistMock = vi.fn(async (reqId: string, content: string) => ({
      path: `managed/${reqId}.dxf`,
      content,
    }));
    const quoteRes = await addPhotoItemToQuote({
      output: snappedOut,
      partName: '004.jpg',
      quantity: 2,
      persistCopy: persistMock,
    });
    expect(quoteRes.addedIds).toHaveLength(1);
    const files = useQuoteStore.getState().files;
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe('004.dxf');
    expect(files[0].quantity).toBe(2);
    expect(files[0].hasOpenContours).toBe(false);
    expect(files[0].metadata?.pierceCount).toBe(8); // 1 outer + 5 holes + 2 slots
    expect(files[0].metadata?.dimensions.width).toBeCloseTo(146.5, 1);
    expect(files[0].metadata?.dimensions.height).toBeCloseTo(snappedOut.report.heightMm, 1);
  }, 30000);

  it('pic/001.jpg: 5v 1-arc R-fillet + 3 holes -> photoCadMiniCadBridge -> preparePartDocument ARC round-trip passes 100%', async () => {
    const img = await loadWorkshopJpeg('001.jpg');

    const out = await runPhotoTraceAsync({
      image: img,
      calibration: {
        mode: 'manual-reference',
        boardType: 'a4-board',
        thicknessMm: 2,
        cameraHeightMm: 450,
        referenceMm: 70.6,
        referenceAxis: 'width',
      },
      params: DEFAULT_TRACE_PARAMS,
    });

    expect(out.report.designIntent?.solverUsed).toBe('planegcs');
    expect(out.report.holeCount).toBe(3);
    expect(out.report.slotCount).toBe(0);
    const outer = out.primitives.find((p): p is PolylinePrimitive => p.role === 'outer' && p.type === 'POLYLINE');
    expect(outer).toBeDefined();
    expect(outer!.vertices).toHaveLength(5);
    const bulges = outer!.vertices.map((v) => Math.abs(v.bulge ?? 0)).filter((b) => b > 0.05);
    expect(bulges).toHaveLength(1);
    expect(bulges[0]).toBeCloseTo(Math.tan(Math.PI / 8), 2);

    const opened = openPhotoItemInMiniCad({
      output: out,
      partName: '001.jpg',
      originRoute: '/upload',
    });
    expect(opened.tabId).toBeTruthy();
    expect(opened.uncalibratedWarning).toBe(false);

    const detach = attachCadWorkspace();
    try {
      const entityMap = useEditorStore.getState().entities;
      const cutReady = extractCutEntitiesFromMap(entityMap);
      expect(cutReady.filter((e) => e.type === 'ARC')).toHaveLength(1);
      expect(cutReady.filter((e) => e.type === 'CIRCLE')).toHaveLength(3);

      const prepared = preparePartDocument(cutReady);
      expect(prepared.parts).toHaveLength(1);
      expect(prepared.parts[0].pierceCount).toBe(4); // 1 filleted outer + 3 circular holes
      expect(prepared.parts[0].polygon.boundingBox.width).toBeCloseTo(70.6, 1);
      expect(prepared.parts[0].area).toBeGreaterThan(8000);
      expect(prepared.parts[0].cutLength).toBeGreaterThan(500);
    } finally {
      detach();
    }
  }, 30000);
});
