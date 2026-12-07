import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  CADEntity,
  CircleEntity,
  LineEntity,
  PolylineEntity,
} from '../../../lib/dxf-editor/types';
import {
  createDefaultCadAuxDocument,
  type AnyCadEntity,
  type BlockDefinition,
  type CadAuxDocument,
  type DimensionCadEntity,
  type EllipseCadEntity,
  type HatchCadEntity,
  type InsertCadEntity,
  type MLeaderCadEntity,
  type MTextCadEntity,
  type SplineCadEntity,
  type TextCadEntity,
  type XLineCadEntity,
} from '../cadEntities';
import { createLayer, getLayerDocument } from '../layerDocument';
import {
  composePlotSheet,
  getPaperDimensionsMm,
  renderPlotSheetToPdfBytes,
  type PlotSheetOptions,
} from '../plotPdfComposer';
import { PlotModal } from '../PlotModal';

afterEach(cleanup);

function makeRectPolyline(
  id: string,
  x0: number,
  y0: number,
  w: number,
  h: number,
  layer = '0',
  color = '#a4e7c2'
): PolylineEntity {
  return {
    id,
    type: 'POLYLINE',
    vertices: [
      { x: x0, y: y0 },
      { x: x0 + w, y: y0 },
      { x: x0 + w, y: y0 + h },
      { x: x0, y: y0 + h },
    ],
    closed: true,
    layer,
    color,
    visible: true,
    locked: false,
  };
}

describe('plotPdfComposer (#27 F-PLOT-EXPORTPDF)', () => {
  it('computes exact A4/A3 paper dimensions and exact 1:1, 1:2, 2:1, and Fit scales', () => {
    expect(getPaperDimensionsMm('A4', 'landscape')).toEqual({ widthMm: 297, heightMm: 210 });
    expect(getPaperDimensionsMm('A4', 'portrait')).toEqual({ widthMm: 210, heightMm: 297 });
    expect(getPaperDimensionsMm('A3', 'landscape')).toEqual({ widthMm: 420, heightMm: 297 });
    expect(getPaperDimensionsMm('A3', 'portrait')).toEqual({ widthMm: 297, heightMm: 420 });

    const rect = makeRectPolyline('r1', 0, 0, 100, 50);
    const map = new Map<string, CADEntity>([[rect.id, rect]]);
    const layerDoc = getLayerDocument(map);
    const auxDoc = createDefaultCadAuxDocument();

    const baseOpts: PlotSheetOptions = {
      paper: 'A4',
      orientation: 'landscape',
      area: 'extents',
      scale: '1:1',
      style: 'monochrome',
    };

    const sheet1to1 = composePlotSheet([rect], layerDoc, auxDoc, baseOpts);
    expect(sheet1to1.effectiveScale).toBe(1);
    const geom1to1 = sheet1to1.polylines.find((p) => p.sourceEntityId === 'r1')!;
    expect(geom1to1).toBeDefined();
    const xs1 = geom1to1.points.map((p) => p.x);
    const ys1 = geom1to1.points.map((p) => p.y);
    expect(Math.max(...xs1) - Math.min(...xs1)).toBeCloseTo(100, 6);
    expect(Math.max(...ys1) - Math.min(...ys1)).toBeCloseTo(50, 6);

    const sheet1to2 = composePlotSheet([rect], layerDoc, auxDoc, { ...baseOpts, scale: '1:2' });
    expect(sheet1to2.effectiveScale).toBe(0.5);
    const geom1to2 = sheet1to2.polylines.find((p) => p.sourceEntityId === 'r1')!;
    const xsHalf = geom1to2.points.map((p) => p.x);
    const ysHalf = geom1to2.points.map((p) => p.y);
    expect(Math.max(...xsHalf) - Math.min(...xsHalf)).toBeCloseTo(50, 6);
    expect(Math.max(...ysHalf) - Math.min(...ysHalf)).toBeCloseTo(25, 6);

    const sheet2to1 = composePlotSheet([rect], layerDoc, auxDoc, {
      ...baseOpts,
      paper: 'A3',
      scale: '2:1',
    });
    expect(sheet2to1.effectiveScale).toBe(2);
    const geom2to1 = sheet2to1.polylines.find((p) => p.sourceEntityId === 'r1')!;
    const xsDouble = geom2to1.points.map((p) => p.x);
    const ysDouble = geom2to1.points.map((p) => p.y);
    expect(Math.max(...xsDouble) - Math.min(...xsDouble)).toBeCloseTo(200, 6);
    expect(Math.max(...ysDouble) - Math.min(...ysDouble)).toBeCloseTo(100, 6);

    const sheetFit = composePlotSheet([rect], layerDoc, auxDoc, { ...baseOpts, scale: 'fit' });
    const geomFit = sheetFit.polylines.find((p) => p.sourceEntityId === 'r1')!;
    for (const pt of geomFit.points) {
      expect(pt.x).toBeGreaterThanOrEqual(sheetFit.printableBox.minX - 1e-6);
      expect(pt.x).toBeLessThanOrEqual(sheetFit.printableBox.maxX + 1e-6);
      expect(pt.y).toBeGreaterThanOrEqual(sheetFit.printableBox.minY - 1e-6);
      expect(pt.y).toBeLessThanOrEqual(sheetFit.printableBox.maxY + 1e-6);
    }
  });

  it('supports monochrome vs layerColors, skips infinite guides in extents, expands blocks, and handles hatches/annotations', () => {
    let entityMap = new Map<string, CADEntity>();
    entityMap = createLayer(entityMap, 'RED_CUT', { color: '#ff0000' });
    entityMap = createLayer(entityMap, 'DIM', { color: '#00ffff' });
    const layerDoc = getLayerDocument(entityMap);
    const redLayerId = [...layerDoc.layers.values()].find((l) => l.name === 'RED_CUT')!.id;
    const dimLayerId = [...layerDoc.layers.values()].find((l) => l.name === 'DIM')!.id;

    const line: LineEntity = {
      id: 'l1',
      type: 'LINE',
      start: { x: 0, y: 0 },
      end: { x: 120, y: 0 },
      layer: redLayerId,
      color: 'ByLayer',
      visible: true,
      locked: false,
    };
    const hiddenCircle: CircleEntity = {
      id: 'c-hidden',
      type: 'CIRCLE',
      center: { x: 5000, y: 5000 },
      radius: 100,
      layer: '0',
      color: '#00ff00',
      visible: false,
      locked: false,
    };
    const xline: XLineCadEntity = {
      id: 'xl1',
      type: 'XLINE',
      origin: { x: 60, y: 35 },
      direction: { x: 0, y: 1 },
      layer: '0',
      color: '#ffffff',
      visible: true,
      locked: false,
      cncIntent: 'non-cut',
    };
    const ellipse: EllipseCadEntity = {
      id: 'el1',
      type: 'ELLIPSE',
      center: { x: 30, y: 35 },
      majorAxis: { x: 15, y: 0 },
      ratio: 0.6,
      startParam: 0,
      endParam: 2 * Math.PI,
      layer: redLayerId,
      color: 'ByLayer',
      visible: true,
      locked: false,
    };
    const spline: SplineCadEntity = {
      id: 'sp1',
      type: 'SPLINE',
      degree: 3,
      controlPoints: [
        { x: 10, y: 10 },
        { x: 40, y: 60 },
        { x: 90, y: 10 },
        { x: 110, y: 60 },
      ],
      closed: false,
      layer: redLayerId,
      color: 'ByLayer',
      visible: true,
      locked: false,
    };
    const text: TextCadEntity = {
      id: 'txt1',
      type: 'TEXT',
      position: { x: 10, y: 65 },
      text: 'Thép tấm CT3 — Bản vẽ cắt Laser',
      height: 5,
      rotation: 0,
      layer: dimLayerId,
      color: 'ByLayer',
      visible: true,
      locked: false,
    };
    const mtext: MTextCadEntity = {
      id: 'mtxt1',
      type: 'MTEXT',
      position: { x: 70, y: 65 },
      text: 'Dòng 1\nDòng 2',
      height: 4,
      width: 40,
      rotation: 0,
      layer: dimLayerId,
      color: 'ByLayer',
      visible: true,
      locked: false,
    };
    const dim: DimensionCadEntity = {
      id: 'dim1',
      type: 'DIMENSION',
      kind: 'linear',
      defPoint1: { x: 0, y: 0 },
      defPoint2: { x: 120, y: 0 },
      textPosition: { x: 60, y: -12 },
      measurement: 120,
      layer: dimLayerId,
      color: 'ByLayer',
      visible: true,
      locked: false,
    };
    const mleader: MLeaderCadEntity = {
      id: 'mld1',
      type: 'MLEADER',
      vertices: [
        { x: 60, y: 35 },
        { x: 85, y: 55 },
        { x: 105, y: 55 },
      ],
      text: 'Ø24 THRU',
      textPosition: { x: 107, y: 55 },
      height: 3.5,
      layer: dimLayerId,
      color: 'ByLayer',
      visible: true,
      locked: false,
    };
    const ansiHatch: HatchCadEntity = {
      id: 'h-ansi',
      type: 'HATCH',
      pattern: 'ANSI31',
      scale: 2,
      angle: 0,
      loops: [
        {
          closed: true,
          vertices: [
            { x: 0, y: 0 },
            { x: 120, y: 0 },
            { x: 120, y: 70 },
            { x: 0, y: 70 },
          ],
        },
        // Interior hole island (40..80 × 20..50) excluded by even-odd scanline clipping
        {
          closed: true,
          vertices: [
            { x: 40, y: 20 },
            { x: 80, y: 20 },
            { x: 80, y: 50 },
            { x: 40, y: 50 },
          ],
        },
      ],
      layer: dimLayerId,
      color: 'ByLayer',
      visible: true,
      locked: false,
    };
    const solidHatch: HatchCadEntity = {
      id: 'h-solid',
      type: 'HATCH',
      pattern: 'SOLID',
      scale: 1,
      angle: 0,
      solid: true,
      loops: [
        {
          closed: true,
          vertices: [
            { x: 5, y: 5 },
            { x: 25, y: 5 },
            { x: 25, y: 25 },
            { x: 5, y: 25 },
          ],
        },
        {
          closed: true,
          vertices: [
            { x: 10, y: 10 },
            { x: 20, y: 10 },
            { x: 20, y: 20 },
            { x: 10, y: 20 },
          ],
        },
      ],
      layer: redLayerId,
      color: 'ByLayer',
      visible: true,
      locked: false,
    };
    const blockDef: BlockDefinition = {
      name: 'BOLT_HOLE',
      basePoint: { x: 0, y: 0 },
      entities: [
        {
          id: 'blk-c',
          type: 'CIRCLE',
          center: { x: 0, y: 0 },
          radius: 4,
          layer: '0',
          color: 'ByBlock',
          visible: true,
          locked: false,
        },
      ],
    };
    const insert: InsertCadEntity = {
      id: 'ins-bolt',
      type: 'INSERT',
      blockName: 'BOLT_HOLE',
      position: { x: 100, y: 35 },
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      layer: redLayerId,
      color: 'ByLayer',
      visible: true,
      locked: false,
    };

    const auxDoc: CadAuxDocument = {
      ...createDefaultCadAuxDocument(),
      blocks: new Map([['BOLT_HOLE', blockDef]]),
    };

    const entities: AnyCadEntity[] = [
      line,
      hiddenCircle,
      xline,
      ellipse,
      spline,
      text,
      mtext,
      dim,
      mleader,
      ansiHatch,
      solidHatch,
      insert,
    ];

    // Snapshot for strict read-only verification
    const beforeEntitiesJson = JSON.stringify(entities);
    const beforeLayerRev = layerDoc.revision;
    const beforeAuxRev = auxDoc.revision;

    const monoSheet = composePlotSheet(entities, layerDoc, auxDoc, {
      paper: 'A4',
      orientation: 'landscape',
      area: 'extents',
      scale: 'fit',
      style: 'monochrome',
      title: 'CNC Bracket Rev 2',
    });

    // Hidden circle was skipped; infinite XLINE didn't blow up extents
    expect(monoSheet.worldBounds.maxX).toBeLessThan(200);
    expect(monoSheet.polylines.every((p) => p.strokeColor === '#000000')).toBe(true);
    expect(monoSheet.texts.every((t) => t.color === '#000000')).toBe(true);
    // Clipped XLINE rendered dashed
    expect(monoSheet.polylines.some((p) => p.sourceEntityId === 'xl1' && p.dashed)).toBe(true);
    // Expanded INSERT block primitive present
    expect(monoSheet.polylines.some((p) => p.sourceEntityId === 'ins-bolt::0')).toBe(true);
    // ANSI31 hatch generated clipped strokes & none cross interior hole center (60, 35)
    const ansiStrokes = monoSheet.polylines.filter((p) => p.sourceEntityId === 'h-ansi');
    expect(ansiStrokes.length).toBeGreaterThan(5);
    const holeCenterSheet = {
      x:
        (monoSheet.printableBox.minX + monoSheet.printableBox.maxX) * 0.5 +
        (60 - (monoSheet.worldBounds.minX + monoSheet.worldBounds.maxX) * 0.5) *
          monoSheet.effectiveScale,
      y:
        (monoSheet.printableBox.minY + monoSheet.printableBox.maxY) * 0.5 -
        (35 - (monoSheet.worldBounds.minY + monoSheet.worldBounds.maxY) * 0.5) *
          monoSheet.effectiveScale,
    };
    const innerHalfW = 15 * monoSheet.effectiveScale;
    const innerHalfH = 10 * monoSheet.effectiveScale;
    for (const seg of ansiStrokes) {
      const midX = (seg.points[0].x + seg.points[1].x) * 0.5;
      const midY = (seg.points[0].y + seg.points[1].y) * 0.5;
      const insideHole =
        Math.abs(midX - holeCenterSheet.x) < innerHalfW &&
        Math.abs(midY - holeCenterSheet.y) < innerHalfH;
      expect(insideHole).toBe(false);
    }
    expect(monoSheet.polygons).toHaveLength(1);
    expect(monoSheet.polygons[0].loops).toHaveLength(2);
    // Dimension label & Vietnamese text & MText lines rendered
    expect(monoSheet.texts.some((t) => t.text === '120.00')).toBe(true);
    expect(monoSheet.texts.some((t) => t.text.includes('Thép tấm'))).toBe(true);
    expect(monoSheet.texts.some((t) => t.text === 'Dòng 2')).toBe(true);

    const colorSheet = composePlotSheet(entities, layerDoc, auxDoc, {
      paper: 'A3',
      orientation: 'portrait',
      area: 'extents',
      scale: 'fit',
      style: 'layerColors',
    });
    expect(colorSheet.polylines.find((p) => p.sourceEntityId === 'l1')?.strokeColor).toBe('#ff0000');
    expect(colorSheet.polylines.find((p) => p.sourceEntityId === 'ins-bolt::0')?.strokeColor).toBe(
      '#ff0000'
    );
    expect(colorSheet.texts.find((t) => t.sourceEntityId === 'txt1')?.color).toBe('#00ffff');

    // Emit real vector PDF bytes via jsPDF and verify %PDF- header
    const pdfBytesMono = renderPlotSheetToPdfBytes(monoSheet);
    expect(pdfBytesMono).toBeInstanceOf(Uint8Array);
    expect(pdfBytesMono.byteLength).toBeGreaterThan(1500);
    const header = String.fromCharCode(...pdfBytesMono.slice(0, 5));
    expect(header).toBe('%PDF-');

    const pdfBytesColor = renderPlotSheetToPdfBytes(colorSheet);
    expect(String.fromCharCode(...pdfBytesColor.slice(0, 5))).toBe('%PDF-');

    // Strict read-only invariant: zero mutation to entities, layerDoc, or auxDoc
    expect(JSON.stringify(entities)).toBe(beforeEntitiesJson);
    expect(layerDoc.revision).toBe(beforeLayerRev);
    expect(auxDoc.revision).toBe(beforeAuxRev);
  });

  it('validates Window plot area bounds and rejects degenerate windows', () => {
    const rect = makeRectPolyline('r1', 0, 0, 100, 100);
    const map = new Map<string, CADEntity>([[rect.id, rect]]);
    const layerDoc = getLayerDocument(map);
    const auxDoc = createDefaultCadAuxDocument();

    const winSheet = composePlotSheet([rect], layerDoc, auxDoc, {
      paper: 'A4',
      orientation: 'landscape',
      area: 'window',
      windowMin: { x: 0, y: 0 },
      windowMax: { x: 50, y: 50 },
      scale: '1:1',
      style: 'monochrome',
    });
    expect(winSheet.worldBounds).toEqual({ minX: 0, minY: 0, maxX: 50, maxY: 50 });

    expect(() =>
      composePlotSheet([rect], layerDoc, auxDoc, {
        paper: 'A4',
        orientation: 'landscape',
        area: 'window',
        windowMin: { x: 10, y: 10 },
        windowMax: { x: 10, y: 50 },
        scale: 'fit',
        style: 'monochrome',
      })
    ).toThrow(/Plot Window/);
  });
});

describe('PlotModal UI contract (#27 F-PLOT-EXPORTPDF)', () => {
  it('renders live SVG preview, updates paper/orientation/style controls, and exports valid PDF bytes read-only', async () => {
    const rect = makeRectPolyline('r1', 0, 0, 120, 70);
    const map = new Map<string, CADEntity>([[rect.id, rect]]);
    const layerDoc = getLayerDocument(map);
    const auxDoc = createDefaultCadAuxDocument();
    const snapshotBefore = JSON.stringify([rect]);

    const onExportPdf = vi.fn();
    const onClose = vi.fn();

    render(
      createElement(PlotModal, {
        entities: [rect],
        layerDoc,
        auxDoc,
        drawingTitle: 'Part_A',
        onExportPdf,
        onClose,
      })
    );

    expect(screen.getByRole('dialog', { name: 'Plot / Export PDF' })).toBeTruthy();
    const svg = screen.getByTestId('plot-svg-preview');
    expect(svg.getAttribute('viewBox')).toBe('0 0 297 210');

    // Switch to A3 Portrait -> SVG viewBox updates immediately
    fireEvent.change(screen.getByLabelText('Paper Size'), { target: { value: 'A3' } });
    fireEvent.change(screen.getByLabelText('Orientation'), { target: { value: 'portrait' } });
    expect(screen.getByTestId('plot-svg-preview').getAttribute('viewBox')).toBe('0 0 297 420');

    // Switch scale & plot style
    fireEvent.change(screen.getByLabelText('Plot Scale'), { target: { value: '1:1' } });
    fireEvent.change(screen.getByLabelText('Plot Style'), { target: { value: 'layerColors' } });

    // Export PDF emits genuine %PDF- bytes
    fireEvent.click(screen.getByRole('button', { name: 'Export PDF' }));
    await waitFor(() => expect(onExportPdf).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Part_A-A3-portrait\.pdf/));
    const [bytes, filename] = onExportPdf.mock.calls[0] as [Uint8Array, string];
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-');
    expect(filename).toBe('Part_A-A3-portrait.pdf');

    // Read-only invariant preserved
    expect(JSON.stringify([rect])).toBe(snapshotBefore);
    expect(layerDoc.revision).toBe(0);
    expect(auxDoc.revision).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
