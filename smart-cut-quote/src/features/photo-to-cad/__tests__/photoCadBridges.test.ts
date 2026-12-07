import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseDxf, extractEntities } from '@smart-cut/core/lib/dxf-converter/dxfParser';
import type { ArcEntity, CADEntity, CircleEntity, LineEntity } from '../../../lib/dxf-editor/types';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { useQuoteStore } from '../../../stores/quoteStore';
import { preparePartDocument, verifyPartReadback } from '../../../components/mini-cad/partDocument';
import { asAnyCadEntity, asStoreCadEntity, getCadAuxDocument } from '../../../components/mini-cad/cadEntities';
import { partitionCncCutInventory } from '../../../components/mini-cad/xlineRayGeometry';
import {
  attachCadWorkspace,
  getCadTabs,
  getCadWorkspace,
  resetCadDrawing,
} from '../../../components/mini-cad/workspaceSession';
import type { CadPrimitive, TracePipelineOutput, TraceReport } from '../core/types';
import { addPhotoItemToQuote, canAddPhotoToQuote } from '../bridge/photoCadQuoteBridge';
import {
  buildMiniCadEntitiesFromPhoto,
  openPhotoItemInMiniCad,
} from '../bridge/photoCadMiniCadBridge';

const BASE_CUT = { layer: '0', color: '#a4e7c2', visible: true, locked: false } as const;

function makeLine(id: string, x1: number, y1: number, x2: number, y2: number): LineEntity {
  return { ...BASE_CUT, id, type: 'LINE', start: { x: x1, y: y1 }, end: { x: x2, y: y2 } };
}

function makeCircle(id: string, x: number, y: number, radius: number): CircleEntity {
  return { ...BASE_CUT, id, type: 'CIRCLE', center: { x, y }, radius };
}

function makeArc(
  id: string,
  x: number,
  y: number,
  radius: number,
  startAngle: number,
  endAngle: number
): ArcEntity {
  return { ...BASE_CUT, id, type: 'ARC', center: { x, y }, radius, startAngle, endAngle };
}

function makeMinimalOutput(
  primitives: CadPrimitive[],
  reportOverrides: Partial<TraceReport> = {}
): TracePipelineOutput {
  const report: TraceReport = {
    widthMm: 100,
    heightMm: 80,
    areaMm2: 8000,
    cutPerimeterMm: 360,
    outerCount: 1,
    holeCount: 0,
    slotCount: 0,
    holes: [],
    warnings: [],
    scaleStatus: 'calibrated-manual',
    ...reportOverrides,
  };
  return {
    calibration: {
      ok: true,
      modeUsed: report.scaleStatus === 'calibrated-aruco' ? 'aruco-auto' : 'manual-reference',
      mmPerPx: 0.15,
      detectedMarkerIds: report.scaleStatus === 'calibrated-aruco' ? [0, 1, 2, 3] : [],
      tiltDegEstimate: 0,
      warnings: [],
      rectifiedImage: { width: 10, height: 10, data: new Uint8ClampedArray(400) },
      parallaxScaleFactor: 1,
    },
    primitives,
    report,
    dxfText: '',
  };
}

/** Synthetic 004-like bracket: 146.5 x 196.57 mm + Ø80 bore + 4x Ø5.2 bolts + 2x 26.5x9.0 vertical slots. */
function make004LikeOutput(scaleStatus: TraceReport['scaleStatus'] = 'calibrated-manual'): TracePipelineOutput {
  const W = 146.5;
  const H = 196.57;
  const primitives: CadPrimitive[] = [
    {
      id: 'outer-0',
      role: 'outer',
      layer: '0',
      type: 'POLYLINE',
      closed: true,
      vertices: [
        { x: 0, y: 0 },
        { x: W, y: 0 },
        { x: W, y: H },
        { x: 0, y: H },
      ],
    },
    {
      id: 'bore-1',
      role: 'hole',
      layer: '0',
      type: 'CIRCLE',
      cx: W * 0.5,
      cy: 62,
      r: 40,
      source: 'bright-hole',
      suggestedStdMm: 80,
    },
    { id: 'bolt-1', role: 'hole', layer: '0', type: 'CIRCLE', cx: 20, cy: 20, r: 2.6, source: 'bright-hole' },
    { id: 'bolt-2', role: 'hole', layer: '0', type: 'CIRCLE', cx: W - 20, cy: 20, r: 2.6, source: 'bright-hole' },
    { id: 'bolt-3', role: 'hole', layer: '0', type: 'CIRCLE', cx: 20, cy: H - 20, r: 2.6, source: 'bright-hole' },
    { id: 'bolt-4', role: 'hole', layer: '0', type: 'CIRCLE', cx: W - 20, cy: H - 20, r: 2.6, source: 'bright-hole' },
    {
      id: 'slot-1',
      role: 'slot',
      layer: '0',
      type: 'SLOT',
      center: { x: 35, y: 145 },
      length: 26.5,
      width: 9.0,
      radius: 4.5,
      angleDeg: 90,
      source: 'bright-hole',
    },
    {
      id: 'slot-2',
      role: 'slot',
      layer: '0',
      type: 'SLOT',
      center: { x: W - 35, y: 145 },
      length: 26.5,
      width: 9.0,
      radius: 4.5,
      angleDeg: 90,
      source: 'bright-hole',
    },
  ];
  const expectedArea =
    W * H -
    Math.PI * 40 * 40 -
    4 * Math.PI * 2.6 * 2.6 -
    2 * ((26.5 - 9.0) * 9.0 + Math.PI * 4.5 * 4.5);

  return makeMinimalOutput(primitives, {
    widthMm: W,
    heightMm: H,
    areaMm2: expectedArea,
    holeCount: 5,
    slotCount: 2,
    scaleStatus,
    bboxMm: { minX: 0, minY: 0, maxX: W, maxY: H },
  });
}

/** Synthetic 001-like filleted plate + slot + 3 holes (with slight tilt to verify auto-leveling). */
function makeFilletedSlotOutput(
  scaleStatus: TraceReport['scaleStatus'] = 'calibrated-manual',
  datumAngleDeg = 0
): TracePipelineOutput {
  // In image Y-down coordinates: top-left corner at (0,0) has R=20 fillet (bulge = tan(pi/8) = sqrt(2)-1)
  // Clockwise in Y-down (0,20)->(20,0)->(100,0)->(100,120)->(0,120):
  // Going from (0,20) to (20,0) around center (20,20) in Y-down is CW (angle -pi -> -pi/2 -> positive +pi/2 in Y-down!).
  // Wait: in Y-down atan2(0-20, 0-20) = -pi, atan2(0-20, 20-20) = -pi/2 -> delta = +pi/2 (CCW in Y-down algebraic coordinates) -> bulge = +tan(pi/8)!
  const bulge90 = Math.tan(Math.PI / 8);
  const primitives: CadPrimitive[] = [
    {
      id: 'outer-fillet',
      role: 'outer',
      layer: '0',
      type: 'POLYLINE',
      closed: true,
      vertices: [
        { x: 0, y: 20, bulge: bulge90 },
        { x: 20, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 120 },
        { x: 0, y: 120 },
      ],
    },
    { id: 'h1', role: 'hole', layer: '0', type: 'CIRCLE', cx: 50, cy: 35, r: 15, source: 'bright-hole' },
    { id: 'h2', role: 'hole', layer: '0', type: 'CIRCLE', cx: 25, cy: 95, r: 4, source: 'bright-hole' },
    { id: 'h3', role: 'hole', layer: '0', type: 'CIRCLE', cx: 75, cy: 95, r: 4, source: 'bright-hole' },
    {
      id: 's1',
      role: 'slot',
      layer: '0',
      type: 'SLOT',
      center: { x: 50, y: 72 },
      length: 30,
      width: 10,
      radius: 5,
      angleDeg: 0,
      source: 'bright-hole',
    },
  ];
  return makeMinimalOutput(primitives, {
    widthMm: 100,
    heightMm: 120,
    holeCount: 3,
    slotCount: 1,
    scaleStatus,
    bboxMm: { minX: 0, minY: 0, maxX: 100, maxY: 120 },
    designIntent: {
      datumAngleDeg,
      symmetryApplied: false,
      symmetryScore: 0,
      parallelStripApplied: false,
      solverUsed: 'planegcs',
      equalizedHoleGroups: 0,
      constraintsSummary: [],
    },
  });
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

beforeEach(() => {
  useQuoteStore.getState().resetQuote();
  resetCadDrawing();
});

describe('Scale Safety Gate & photoCadQuoteBridge', () => {
  it('blocks estimated-uncalibrated and allows calibrated-manual / calibrated-aruco', async () => {
    expect(canAddPhotoToQuote('estimated-uncalibrated')).toBe(false);
    expect(canAddPhotoToQuote('calibrated-manual')).toBe(true);
    expect(canAddPhotoToQuote('calibrated-aruco')).toBe(true);

    const persistMock = vi.fn();
    const uncalibrated = make004LikeOutput('estimated-uncalibrated');

    await expect(
      addPhotoItemToQuote({
        output: uncalibrated,
        partName: '004.jpg',
        quantity: 2,
        persistCopy: persistMock,
      })
    ).rejects.toThrow(/Chưa có tỷ lệ thực tế|thước kẹp|ArUco/i);

    expect(persistMock).not.toHaveBeenCalled();
    expect(useQuoteStore.getState().files).toHaveLength(0);
  });

  it('emits cut-only Layer 0 DXF and commits 004-like part with quantity=3 and pierceCount=8 into useQuoteStore', async () => {
    const output = make004LikeOutput('calibrated-manual');
    let savedContent = '';

    const persistMock = vi.fn(async (requestId: string, content: string) => {
      savedContent = content;
      return { path: `managed/${requestId}.dxf`, content };
    });

    const result = await addPhotoItemToQuote({
      output,
      partName: 'workshop/004.jpg',
      quantity: 3,
      persistCopy: persistMock,
    });

    expect(persistMock).toHaveBeenCalledTimes(1);
    expect(result.addedIds).toHaveLength(1);
    expect(result.path).toContain('managed/');

    // Assert emitted DXF has ZERO entities on layer DIM
    const parsed = parseDxf(savedContent);
    expect(parsed.success).toBe(true);
    const dxfEntities = extractEntities(parsed.data!);
    expect(dxfEntities.length).toBe(8);
    expect(dxfEntities.filter((e) => e.layer === 'DIM')).toHaveLength(0);
    expect(dxfEntities.every((e) => e.layer === '0')).toBe(true);

    // Assert QuoteStore entry
    const files = useQuoteStore.getState().files;
    expect(files).toHaveLength(1);
    const added = files[0];
    expect(added.id).toBe(result.addedIds[0]);
    expect(added.name).toBe('004.dxf');
    expect(added.path).toBe(result.path);
    expect(added.quantity).toBe(3);
    expect(added.hasOpenContours).toBe(false);
    expect(added.status).toBe('ok');
    expect(added.metadata?.pierceCount).toBe(8);
    expect(added.metadata?.dimensions.width).toBeCloseTo(146.5, 1);
    expect(added.metadata?.dimensions.height).toBeCloseTo(196.57, 1);
    expect(added.partPolygon).toBeDefined();
    expect(useQuoteStore.getState().dxfAnalysisResults.get(result.path)?.partCount).toBe(1);
  });

  it('aborts cleanly without mutating QuoteStore if draftSessionId rotates mid-flight', async () => {
    const output = make004LikeOutput('calibrated-aruco');
    await expect(
      addPhotoItemToQuote({
        output,
        partName: 'aruco-plate.png',
        persistCopy: async (requestId, content) => {
          useQuoteStore.getState().resetQuote();
          return { path: `managed/${requestId}.dxf`, content };
        },
      })
    ).rejects.toThrow(/Báo giá đích đã đổi/i);

    expect(useQuoteStore.getState().files).toHaveLength(0);
  });
});

describe('partDocument.ts ArcEntity curved contour support', () => {
  it('validates and computes exact area/cutLength for 100x80 filleted plate (R=20) + Ø20 hole', () => {
    // 100x80 plate with top-right corner R=20 fillet (center 80,60; 0 -> pi/2) + Ø20 hole at (40,40)
    const entities: CADEntity[] = [
      makeLine('bottom', 0, 0, 100, 0),
      makeLine('right', 100, 0, 100, 60),
      makeArc('fillet', 80, 60, 20, 0, Math.PI / 2),
      makeLine('top', 80, 80, 0, 80),
      makeLine('left', 0, 80, 0, 0),
      makeCircle('hole', 40, 40, 10),
    ];

    const prepared = preparePartDocument(entities);
    expect(prepared.parts).toHaveLength(1);

    const part = prepared.parts[0];
    const analyticalArea = 100 * 80 - (400 - 100 * Math.PI) - 100 * Math.PI; // = 7600 mm²
    const analyticalCutLength = 100 + 60 + 80 + 80 + 20 * (Math.PI / 2) + 20 * Math.PI;

    expect(Math.abs(part.area - analyticalArea)).toBeLessThan(0.5);
    expect(part.area).toBeCloseTo(analyticalArea, 4);
    expect(Math.abs(part.cutLength - analyticalCutLength)).toBeLessThan(0.05);
    expect(part.cutLength).toBeCloseTo(analyticalCutLength, 6);
    expect(part.pierceCount).toBe(2);
    expect(part.polygon.boundingBox.width).toBeCloseTo(100, 3);
    expect(part.polygon.boundingBox.height).toBeCloseTo(80, 3);
    expect(() => verifyPartReadback(entities, prepared.content)).not.toThrow();
  });

  it('validates and computes exact metrics for an oblong slot (2 LINE + 2 semicircular ARC)', () => {
    // 40 x 12 mm horizontal slot (R = 6, straight length = 28) centered at (50, 40)
    const entities: CADEntity[] = [
      makeLine('s-bot', 36, 34, 64, 34),
      makeArc('s-right', 64, 40, 6, 1.5 * Math.PI, Math.PI / 2),
      makeLine('s-top', 64, 46, 36, 46),
      makeArc('s-left', 36, 40, 6, Math.PI / 2, 1.5 * Math.PI),
    ];

    const prepared = preparePartDocument(entities);
    expect(prepared.parts).toHaveLength(1);
    const part = prepared.parts[0];
    const expectedArea = 28 * 12 + Math.PI * 36;
    const expectedCutLen = 28 * 2 + Math.PI * 12;

    expect(part.area).toBeCloseTo(expectedArea, 4);
    expect(part.cutLength).toBeCloseTo(expectedCutLen, 6);
    expect(part.pierceCount).toBe(1);
    expect(part.polygon.boundingBox.width).toBeCloseTo(40, 3);
    expect(part.polygon.boundingBox.height).toBeCloseTo(12, 3);
  });

  it('handles 1e-5 trig endpoint roundtrip on ARC while keeping strict 1e-7 tolerance for pure straight LINEs', () => {
    // Slightly perturbed endpoint (2e-5 mm) at ARC-LINE join succeeds
    const entitiesWithArc: CADEntity[] = [
      makeLine('bottom', 0, 0, 100, 0),
      makeLine('right', 100, 0, 100, 60 - 2e-5),
      makeArc('fillet', 80, 60, 20, 0, Math.PI / 2),
      makeLine('top', 80, 80, 0, 80),
      makeLine('left', 0, 80, 0, 0),
    ];
    expect(() => preparePartDocument(entitiesWithArc)).not.toThrow();

    // Pure straight LINE contour with same 2e-5 mm gap MUST still fail (preserving 1e-7 strictness)
    const openStraightRect: CADEntity[] = [
      makeLine('bottom', 0, 0, 100, 0),
      makeLine('right', 100, 0, 100, 80 - 2e-5),
      makeLine('top', 100, 80, 0, 80),
      makeLine('left', 0, 80, 0, 0),
    ];
    expect(() => preparePartDocument(openStraightRect)).toThrow();

    // Standalone open ARC and ARC crossing a CIRCLE must fail
    expect(() => preparePartDocument([makeArc('open', 0, 0, 20, 0, Math.PI / 2)])).toThrow();
    expect(() =>
      preparePartDocument([
        ...entitiesWithArc,
        makeCircle('touching-arc', 100, 80, 10), // intersects R=20 fillet arc centered at (80,60)
      ])
    ).toThrow();
  });
});

describe('photoCadMiniCadBridge', () => {
  it('converts bulged POLYLINE + SLOT + CIRCLE into Layer 0 cut primitives + Layer DIM non-cut annotations and passes preparePartDocument', () => {
    const output = makeFilletedSlotOutput('calibrated-manual', 0);
    const { entities, nonCutIds } = buildMiniCadEntitiesFromPhoto(output);

    const cutEntities = entities.filter((e) => e.layer === '0');
    const dimEntities = entities.filter((e) => e.layer === 'DIM');

    expect(cutEntities.length).toBeGreaterThan(0);
    expect(dimEntities.length).toBeGreaterThan(0);
    expect(nonCutIds).toHaveLength(dimEntities.length);
    expect(cutEntities.every((e) => ['LINE', 'CIRCLE', 'ARC', 'POLYLINE'].includes(e.type))).toBe(true);
    expect(cutEntities.every((e) => e.color.toLowerCase() === '#a4e7c2')).toBe(true);

    // Outer bulged polyline (5v, 1 arc) -> 4 LINE + 1 ARC; Slot -> 2 LINE + 2 ARC; 3 holes -> 3 CIRCLE
    expect(cutEntities.filter((e) => e.type === 'ARC')).toHaveLength(3);
    expect(cutEntities.filter((e) => e.type === 'LINE')).toHaveLength(6);
    expect(cutEntities.filter((e) => e.type === 'CIRCLE')).toHaveLength(3);

    // Open in MiniCAD from /upload (detached) -> attach workspace -> verify round-trip to preparePartDocument
    const opened = openPhotoItemInMiniCad({
      output,
      partName: '001.jpg',
      originRoute: '/upload',
    });

    expect(opened.tabId).toBeTruthy();
    expect(opened.entityCount).toBe(entities.length);
    expect(opened.uncalibratedWarning).toBe(false);

    const detach = attachCadWorkspace();
    try {
      const entityMap = useEditorStore.getState().entities;
      expect(entityMap.size).toBe(entities.length);

      const aux = getCadAuxDocument(entityMap);
      for (const dimId of nonCutIds) {
        expect(aux.cncIntents.get(dimId)).toBe('non-cut');
      }

      const cutReady = extractCutEntitiesFromMap(entityMap);
      expect(cutReady).toHaveLength(cutEntities.length);

      const prepared = preparePartDocument(cutReady);
      expect(prepared.parts).toHaveLength(1);
      expect(prepared.parts[0].pierceCount).toBe(5); // 1 outer + 3 circles + 1 slot

      const expectedArea =
        100 * 120 -
        (400 - 100 * Math.PI) - // R=20 corner fillet
        Math.PI * 15 * 15 -
        2 * Math.PI * 4 * 4 -
        ((30 - 10) * 10 + Math.PI * 5 * 5);
      expect(prepared.parts[0].area).toBeCloseTo(expectedArea, 2);
      expect(prepared.parts[0].polygon.boundingBox.width).toBeCloseTo(100, 2);
      expect(prepared.parts[0].polygon.boundingBox.height).toBeCloseTo(120, 2);
    } finally {
      detach();
    }
  });

  it('sets uncalibratedWarning and intake notice when opening an uncalibrated photo, and creates a new tab when called inside /cad', () => {
    const detach = attachCadWorkspace();
    try {
      const initialTabs = getCadTabs().length;
      const uncalibrated = makeFilletedSlotOutput('estimated-uncalibrated');
      const res = openPhotoItemInMiniCad({
        output: uncalibrated,
        partName: 'raw-photo.jpg',
        originRoute: '/cad',
      });

      expect(res.uncalibratedWarning).toBe(true);
      expect(getCadTabs().length).toBe(initialTabs + 1);
      expect(getCadWorkspace().id).toBe(res.tabId);
      expect(getCadWorkspace().notice).toMatch(/chưa hiệu chuẩn tỷ lệ/i);
      expect(useEditorStore.getState().entities.size).toBe(res.entityCount);
    } finally {
      detach();
    }
  });
});
