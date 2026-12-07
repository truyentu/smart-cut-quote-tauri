import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ArcEntity,
  CADEntity,
  CircleEntity,
  LineEntity,
  PolylineEntity,
} from '../../../lib/dxf-editor/types';
import {
  createDefaultCadAuxDocument,
  nextCadAuxRevision,
  type AnyCadEntity,
  type BlockDefinition,
  type CenterLineCadEntity,
  type CenterMarkCadEntity,
  type DimensionCadEntity,
  type EllipseCadEntity,
  type HatchCadEntity,
  type InsertCadEntity,
  type MLeaderCadEntity,
  type MTextCadEntity,
  type RayCadEntity,
  type SplineCadEntity,
  type TextCadEntity,
  type XLineCadEntity,
} from '../cadEntities';
import { AciColorLinetypeModal } from '../AciColorLinetypeModal';
import {
  ACI_PALETTE,
  aciToHex,
  cleanMTextFormatting,
  hexToNearestAci,
  hexToTrueColor,
  inspectForgivingDxf,
  resolveDxfColorValue,
  resolveMechanicalDashPattern,
  trueColorToHex,
  writeForgivingDxf,
} from '../forgivingDxfCodec';
import { getLayerDocument } from '../layerDocument';

afterEach(cleanup);

describe('#35 F-FORGIVING-DXF-ACI-LTYPES — 256 ACI Palette & Mechanical Linetypes', () => {
  it('resolves complete AutoCAD ACI 1..255 palette, TrueColor (420), and ByLayer/ByBlock accurately', () => {
    expect(aciToHex(1)).toBe('#ff0000');
    expect(aciToHex(2)).toBe('#ffff00');
    expect(aciToHex(3)).toBe('#00ff00');
    expect(aciToHex(4)).toBe('#00ffff');
    expect(aciToHex(5)).toBe('#0000ff');
    expect(aciToHex(6)).toBe('#ff00ff');
    expect(aciToHex(7)).toBe('#ffffff');
    expect(aciToHex(8)).toBe('#808080');
    expect(aciToHex(9)).toBe('#c0c0c0');

    // Negative off-layer ACI maps to absolute color index
    expect(aciToHex(-3)).toBe('#00ff00');

    // All 255 indices are populated valid #rrggbb strings
    for (let i = 1; i <= 255; i++) {
      expect(ACI_PALETTE[i]).toMatch(/^#[0-9a-f]{6}$/);
      expect(aciToHex(i)).toBe(ACI_PALETTE[i]);
    }

    // ACI 30 is vibrant orange; ACI 250..255 is strictly increasing grayscale
    expect(aciToHex(30)).toBe('#ff8000');
    for (let g = 250; g < 255; g++) {
      const a = parseInt(aciToHex(g).slice(1, 3), 16);
      const b = parseInt(aciToHex(g + 1).slice(1, 3), 16);
      expect(b).toBeGreaterThan(a);
    }

    // Standard 1..9 exact reverse mapping
    for (let i = 1; i <= 9; i++) {
      expect(hexToNearestAci(aciToHex(i))).toBe(i);
    }
    expect(hexToNearestAci('#fe0201')).toBe(1);
    expect(hexToNearestAci('#ff8205')).toBe(30);

    // TrueColor 420 & ByLayer/ByBlock resolution
    expect(trueColorToHex(0x12ab34)).toBe('#12ab34');
    expect(hexToTrueColor('#12ab34')).toBe(0x12ab34);
    expect(resolveDxfColorValue(256, undefined, true)).toBe('ByLayer');
    expect(resolveDxfColorValue(0, undefined, true)).toBe('ByBlock');
    expect(resolveDxfColorValue(7, 0x336699, true)).toBe('#336699');
    expect(resolveDxfColorValue(30, undefined, true)).toBe('#ff8000');
  });

  it('resolves all 5 standard mechanical linetypes (PLINEGEN = 1) with optional zoom/scale', () => {
    expect(resolveMechanicalDashPattern('CONTINUOUS')).toEqual([]);
    expect(resolveMechanicalDashPattern('Continuous')).toEqual([]);
    expect(resolveMechanicalDashPattern('DASHED')).toEqual([6, 3]);
    expect(resolveMechanicalDashPattern('Dashed')).toEqual([6, 3]);
    expect(resolveMechanicalDashPattern('HIDDEN')).toEqual([3, 1.5]);
    expect(resolveMechanicalDashPattern('CENTER')).toEqual([12, 2.5, 2.5, 2.5]);
    expect(resolveMechanicalDashPattern('PHANTOM')).toEqual([14, 2.5, 2.5, 2.5, 2.5, 2.5]);

    expect(resolveMechanicalDashPattern('CENTER', 0.5)).toEqual([6, 1.25, 1.25, 1.25]);
    expect(resolveMechanicalDashPattern('ByLayer')).toBeUndefined();
    expect(resolveMechanicalDashPattern('ByBlock')).toBeUndefined();
    expect(resolveMechanicalDashPattern(undefined)).toBeUndefined();
  });

  it('cleans MTEXT inline formatting while preserving Vietnamese UTF-8 characters', () => {
    const raw = '{\\fArial|b1;Thép tấm SS400\\PĐường kính %%c8.5 \\C1;±0.1\\P\\S+0.05^-0.02;}';
    expect(cleanMTextFormatting(raw)).toBe('Thép tấm SS400\nĐường kính Ø8.5 ±0.1\n+0.05/-0.02');
  });
});

describe('#35 F-FORGIVING-DXF-ACI-LTYPES — Strict Framing Guard & Real-World Intake', () => {
  it('rejects truncated or malformed DXF framing cleanly (missing ENDSEC / EOF)', () => {
    const missingEof = '0\nSECTION\n2\nENTITIES\n0\nENDSEC\n';
    const r1 = inspectForgivingDxf(missingEof);
    expect(r1.ok).toBe(false);
    expect(r1.framingError).toBe(true);
    expect(r1.issues[0]).toMatch(/DXF framing/);

    const missingEndsec = '0\nSECTION\n2\nENTITIES\n0\nEOF\n';
    const r2 = inspectForgivingDxf(missingEndsec);
    expect(r2.ok).toBe(false);
    expect(r2.framingError).toBe(true);
    expect(r2.issues[0]).toMatch(/DXF framing/);

    const oddTruncated = '0\nSECTION\n2\nENTITIES\n0\nLINE\n10\n';
    const r3 = inspectForgivingDxf(oddTruncated);
    expect(r3.ok).toBe(false);
    expect(r3.framingError).toBe(true);

    const binaryDxf = 'AutoCAD Binary DXF\r\n\x1a\x00';
    const r4 = inspectForgivingDxf(binaryDxf);
    expect(r4.ok).toBe(false);
    expect(r4.framingError).toBe(true);
  });

  it('accepts R12 (AC1009) legacy POLYLINE+VERTEX+SEQEND with bulge and inch/unitless warnings', () => {
    const r12Dxf = [
      '0', 'SECTION', '2', 'HEADER',
      '9', '$ACADVER', '1', 'AC1009',
      '9', '$INSUNITS', '70', '1',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'POLYLINE', '8', 'SLOT_R12', '62', '30', '70', '1', '66', '1',
      '0', 'VERTEX', '8', 'SLOT_R12', '10', '0', '20', '0', '42', '0',
      '0', 'VERTEX', '8', 'SLOT_R12', '10', '40', '20', '0', '42', '1',
      '0', 'VERTEX', '8', 'SLOT_R12', '10', '40', '20', '20', '42', '0',
      '0', 'VERTEX', '8', 'SLOT_R12', '10', '0', '20', '20', '42', '1',
      '0', 'SEQEND',
      '0', 'ENDSEC',
      '0', 'EOF',
      '',
    ].join('\n');

    const res = inspectForgivingDxf(r12Dxf);
    expect(res.ok).toBe(true);
    expect(res.inventory.version).toBe('AC1009');
    expect(res.inventory.units).toBe(1);
    expect(res.auxDoc!.units.unit).toBe('inch');
    expect(res.dxfMeta!.warnings.some((w) => /Inch/i.test(w))).toBe(true);

    // Auto-registered missing R12 layer SLOT_R12
    expect(res.layerDoc!.layers.has('SLOT_R12')).toBe(true);
    expect(res.entities).toHaveLength(1);
    const poly = res.entities[0] as PolylineEntity;
    expect(poly.type).toBe('POLYLINE');
    expect(poly.closed).toBe(true);
    expect(poly.color).toBe('#ff8000'); // ACI 30
    expect(poly.vertices).toHaveLength(4);
    expect(poly.vertices[1].bulge).toBe(1);
    expect(poly.vertices[3].bulge).toBe(1);
  });

  it('imports AC1032 (2018+) DXF with 3DSOLID, MESH, OBJECTS passthrough & preserves them across Edit -> Export -> Re-open', () => {
    const complexDxf = [
      '0', 'SECTION', '2', 'HEADER',
      '9', '$ACADVER', '1', 'AC1032',
      '9', '$INSUNITS', '70', '4',
      '9', '$CLAYER', '8', 'CUT_PROFILE',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'CLASSES',
      '0', 'CLASS', '1', 'ACDBDICTIONARYWDFLT', '2', 'AcDbDictionaryWithDefault',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'TABLES',
      '0', 'TABLE', '2', 'LTYPE', '70', '3',
      '0', 'LTYPE', '2', 'CONTINUOUS', '70', '0', '3', 'Solid', '72', '65', '73', '0', '40', '0',
      '0', 'LTYPE', '2', 'CENTER', '70', '0', '3', 'Center', '72', '65', '73', '4', '40', '19.5', '49', '12', '49', '-2.5', '49', '2.5', '49', '-2.5',
      '0', 'LTYPE', '2', 'HIDDEN', '70', '0', '3', 'Hidden', '72', '65', '73', '2', '40', '4.5', '49', '3', '49', '-1.5',
      '0', 'ENDTAB',
      '0', 'TABLE', '2', 'LAYER', '70', '3',
      '0', 'LAYER', '2', '0', '70', '0', '62', '7', '6', 'CONTINUOUS',
      '0', 'LAYER', '2', 'CUT_PROFILE', '70', '0', '62', '1', '420', '16744448', '6', 'CONTINUOUS',
      '0', 'LAYER', '2', 'BEND_HIDDEN', '70', '4', '62', '-5', '6', 'HIDDEN',
      '0', 'ENDTAB',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'BLOCKS',
      '0', 'BLOCK', '8', '0', '2', 'M8_HOLE', '70', '0', '10', '0', '20', '0',
      '0', 'CIRCLE', '8', '0', '10', '0', '20', '0', '40', '4.25',
      '0', 'ENDBLK',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LINE', '5', 'A1', '8', 'CUT_PROFILE', '10', '0', '20', '0', '11', '100', '21', '0',
      '0', 'LWPOLYLINE', '5', 'A2', '8', 'CUT_PROFILE', '90', '2', '70', '129', '10', '0', '20', '0', '42', '0.5', '10', '50', '20', '0',
      '0', 'MTEXT', '5', 'A3', '8', '0', '10', '10', '20', '10', '40', '3', '41', '50', '1', 'Cắt Laser\\P%%c8.5',
      '0', 'INSERT', '5', 'A4', '8', 'CUT_PROFILE', '66', '1', '2', 'M8_HOLE', '10', '25', '20', '25', '41', '1', '42', '1', '50', '90',
      '0', 'ATTRIB', '8', '0', '10', '25', '20', '25', '40', '2.5', '1', 'M8x1.25', '2', 'THREAD',
      '0', 'SEQEND',
      '0', '3DSOLID', '5', 'B1', '8', '0', '1', 'OPAQUE_ACIS_SAT_PAYLOAD_1',
      '0', 'MESH', '5', 'B2', '8', '0', '92', '4',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'OBJECTS',
      '0', 'DICTIONARY', '5', 'C1', '3', 'ACAD_GROUP',
      '0', 'ENDSEC',
      '0', 'EOF',
      '',
    ].join('\n');

    const opened = inspectForgivingDxf(complexDxf);
    expect(opened.ok).toBe(true);
    expect(opened.inventory.version).toBe('AC1032');
    expect(opened.entities).toHaveLength(4); // LINE, LWPOLYLINE, MTEXT, INSERT
    expect(opened.dxfMeta!.unsupportedCounts).toEqual({ '3DSOLID': 1, MESH: 1 });
    expect(opened.dxfMeta!.preservedRawEntities).toHaveLength(2);
    expect(opened.dxfMeta!.preservedSections?.CLASSES).toContain('ACDBDICTIONARYWDFLT');
    expect(opened.dxfMeta!.preservedSections?.OBJECTS).toContain('ACAD_GROUP');

    // Verify layer properties (TrueColor 420 on CUT_PROFILE, negative ACI -> off & locked on BEND_HIDDEN)
    const cutLayer = opened.layerDoc!.layers.get('CUT_PROFILE')!;
    expect(cutLayer.color).toBe('#ff8000');
    const bendLayer = opened.layerDoc!.layers.get('BEND_HIDDEN')!;
    expect(bendLayer.on).toBe(false);
    expect(bendLayer.locked).toBe(true);
    expect(bendLayer.lineType).toBe('HIDDEN');

    // Verify INSERT attributes & BLOCK definition
    const insert = opened.entities.find((e) => e.type === 'INSERT') as InsertCadEntity;
    expect(insert.blockName).toBe('M8_HOLE');
    expect(insert.rotation).toBeCloseTo(Math.PI / 2, 6);
    expect(insert.attributes).toEqual({ THREAD: 'M8x1.25' });
    expect(opened.auxDoc!.blocks.get('M8_HOLE')?.entities).toHaveLength(1);

    // Edit: move the LINE endpoint to (150, 0) and add a new CIRCLE
    const editedEntities: AnyCadEntity[] = opened.entities.map((e) =>
      e.type === 'LINE' ? { ...e, end: { x: 150, y: 0 } } : e
    );
    editedEntities.push({
      id: 'new-circle',
      type: 'CIRCLE',
      center: { x: 75, y: 30 },
      radius: 8,
      layer: 'CUT_PROFILE',
      color: '#ff0000',
      visible: true,
      locked: false,
    });

    // Export -> Re-open round-trip
    const exportedDxf = writeForgivingDxf(
      editedEntities,
      opened.layerDoc!,
      opened.auxDoc!,
      opened.dxfMeta
    );
    expect(exportedDxf.endsWith('0\nEOF\n')).toBe(true);
    expect(exportedDxf).toContain('OPAQUE_ACIS_SAT_PAYLOAD_1');
    expect(exportedDxf).toContain('ACAD_GROUP');
    expect(exportedDxf).toContain('PHANTOM');

    const reopened = inspectForgivingDxf(exportedDxf);
    expect(reopened.ok).toBe(true);
    expect(reopened.entities).toHaveLength(5);
    const reLine = reopened.entities.find((e) => e.type === 'LINE') as LineEntity;
    expect(reLine.end).toEqual({ x: 150, y: 0 });
    const rePoly = reopened.entities.find((e) => e.type === 'POLYLINE') as PolylineEntity;
    expect(rePoly.closed).toBe(true);
    expect(rePoly.vertices[0].bulge).toBeCloseTo(0.5, 6);
    const reMtext = reopened.entities.find((e) => e.type === 'MTEXT') as MTextCadEntity;
    expect(reMtext.text).toBe('Cắt Laser\nØ8.5');
    // Passthrough 3DSOLID, MESH, CLASSES, and OBJECTS survived intact!
    expect(reopened.dxfMeta!.unsupportedCounts).toEqual({ '3DSOLID': 1, MESH: 1 });
    expect(reopened.dxfMeta!.preservedRawEntities).toHaveLength(2);
    expect(reopened.dxfMeta!.preservedSections?.OBJECTS).toContain('ACAD_GROUP');
  });

  it('round-trips all 16 AnyCadEntity kinds through writeForgivingDxf -> inspectForgivingDxf', () => {
    const layerDoc = getLayerDocument(new Map<string, CADEntity>());
    const block: BlockDefinition = {
      name: 'TAG_BLK',
      basePoint: { x: 0, y: 0 },
      entities: [
        {
          id: 'blk-l1',
          type: 'LINE',
          start: { x: 0, y: 0 },
          end: { x: 10, y: 0 },
          layer: '0',
          color: 'ByLayer',
          visible: true,
          locked: false,
        },
      ],
    };
    const auxDoc = nextCadAuxRevision({
      blocks: new Map([['TAG_BLK', block]]),
      units: { unit: 'mm', precision: 2, mirrtext: 0 },
      dxfMeta: null,
      cncIntents: new Map(),
    });

    const baseProps = { layer: '0', color: '#ffffff', visible: true, locked: false };
    const all16: AnyCadEntity[] = [
      { id: 'e1', type: 'LINE', start: { x: 0, y: 0 }, end: { x: 50, y: 10 }, ...baseProps } satisfies LineEntity,
      { id: 'e2', type: 'CIRCLE', center: { x: 20, y: 20 }, radius: 10, ...baseProps } satisfies CircleEntity,
      { id: 'e3', type: 'ARC', center: { x: 40, y: 20 }, radius: 12, startAngle: 0, endAngle: Math.PI / 2, ...baseProps } satisfies ArcEntity,
      {
        id: 'e4',
        type: 'POLYLINE',
        vertices: [
          { x: 0, y: 0, bulge: 0.41421356 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
        ],
        closed: true,
        ...baseProps,
      } satisfies PolylineEntity,
      {
        id: 'e5',
        type: 'ELLIPSE',
        center: { x: 60, y: 60 },
        majorAxis: { x: 20, y: 0 },
        ratio: 0.5,
        startParam: 0,
        endParam: Math.PI * 2,
        ...baseProps,
      } satisfies EllipseCadEntity,
      {
        id: 'e6',
        type: 'SPLINE',
        degree: 3,
        controlPoints: [
          { x: 0, y: 0 },
          { x: 10, y: 20 },
          { x: 30, y: 20 },
          { x: 40, y: 0 },
        ],
        closed: false,
        ...baseProps,
      } satisfies SplineCadEntity,
      { id: 'e7', type: 'XLINE', origin: { x: 5, y: 5 }, direction: { x: 1, y: 0 }, ...baseProps } satisfies XLineCadEntity,
      { id: 'e8', type: 'RAY', origin: { x: 5, y: 5 }, direction: { x: 0, y: 1 }, ...baseProps } satisfies RayCadEntity,
      { id: 'e9', type: 'TEXT', position: { x: 10, y: 80 }, text: 'Bản vẽ 01', height: 3.5, rotation: 0, ...baseProps } satisfies TextCadEntity,
      {
        id: 'e10',
        type: 'MTEXT',
        position: { x: 10, y: 90 },
        text: 'Dòng 1\nDòng 2',
        height: 2.5,
        width: 40,
        rotation: 0,
        ...baseProps,
      } satisfies MTextCadEntity,
      {
        id: 'e11',
        type: 'DIMENSION',
        kind: 'linear',
        defPoint1: { x: 0, y: 0 },
        defPoint2: { x: 50, y: 0 },
        textPosition: { x: 25, y: 15 },
        measurement: 50,
        rotation: 0,
        ...baseProps,
      } satisfies DimensionCadEntity,
      {
        id: 'e12',
        type: 'MLEADER',
        vertices: [
          { x: 20, y: 20 },
          { x: 35, y: 35 },
          { x: 45, y: 35 },
        ],
        text: 'Ø20 THRU',
        textPosition: { x: 47, y: 35 },
        height: 2.5,
        arrowSize: 2.5,
        ...baseProps,
      } satisfies MLeaderCadEntity,
      {
        id: 'e13',
        type: 'HATCH',
        pattern: 'ANSI31',
        scale: 1,
        angle: 0,
        loops: [
          {
            closed: true,
            vertices: [
              { x: 0, y: 0 },
              { x: 30, y: 0 },
              { x: 30, y: 30 },
              { x: 0, y: 30 },
            ],
          },
        ],
        ...baseProps,
      } satisfies HatchCadEntity,
      {
        id: 'e14',
        type: 'INSERT',
        blockName: 'TAG_BLK',
        position: { x: 100, y: 100 },
        scaleX: 2,
        scaleY: 2,
        rotation: 0,
        ...baseProps,
      } satisfies InsertCadEntity,
      {
        id: 'e15',
        type: 'CENTERMARK',
        center: { x: 20, y: 20 },
        radius: 10,
        crossSize: 2,
        extension: 2.5,
        lineType: 'CENTER',
        cncIntent: 'non-cut',
        ...baseProps,
      } satisfies CenterMarkCadEntity,
      {
        id: 'e16',
        type: 'CENTERLINE',
        start: { x: -2.5, y: 10 },
        end: { x: 52.5, y: 10 },
        extension: 2.5,
        lineType: 'CENTER',
        cncIntent: 'non-cut',
        ...baseProps,
      } satisfies CenterLineCadEntity,
    ];

    const dxf = writeForgivingDxf(all16, layerDoc, auxDoc);
    const parsed = inspectForgivingDxf(dxf);
    expect(parsed.ok).toBe(true);
    expect(parsed.entities).toHaveLength(16);

    const types = new Set(parsed.entities.map((e) => e.type));
    expect(types).toEqual(
      new Set([
        'LINE',
        'CIRCLE',
        'ARC',
        'POLYLINE',
        'ELLIPSE',
        'SPLINE',
        'XLINE',
        'RAY',
        'TEXT',
        'MTEXT',
        'DIMENSION',
        'MLEADER',
        'HATCH',
        'INSERT',
        'CENTERMARK',
        'CENTERLINE',
      ])
    );
  });
});

describe('#35 F-FORGIVING-DXF-ACI-LTYPES — AciColorLinetypeModal UI', () => {
  it('picks ACI index color, TrueColor hex, mechanical linetype, and respects Escape close', () => {
    const onApply = vi.fn();
    const onClose = vi.fn();

    render(
      createElement(AciColorLinetypeModal, {
        initialColor: 'ByLayer',
        initialLineType: 'CONTINUOUS',
        onApply,
        onClose,
      })
    );

    const dialog = screen.getByRole('dialog', { name: 'ACI Color & Linetype Picker' });
    expect(dialog).toBeInTheDocument();

    // Select ACI 30 from full 256 grid + CENTER linetype
    fireEvent.click(screen.getByLabelText('ACI 30 (#ff8000)'));
    fireEvent.click(screen.getByText(/CENTER \(Center\)/).closest('button')!);
    fireEvent.click(screen.getByText('Apply Style'));

    expect(onApply).toHaveBeenCalledWith({
      color: '#ff8000',
      aciIndex: 30,
      lineType: 'CENTER',
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Re-render to test TrueColor hex input + PHANTOM + validation + Tab trap + Escape
    cleanup();
    onApply.mockReset();
    onClose.mockReset();
    render(
      createElement(AciColorLinetypeModal, {
        initialColor: '#ffffff',
        initialLineType: 'DASHED',
        onApply,
        onClose,
      })
    );

    const hexInput = screen.getByLabelText('TrueColor Hex');
    fireEvent.change(hexInput, { target: { value: 'invalid' } });
    fireEvent.click(screen.getByText('Apply Style'));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(onApply).not.toHaveBeenCalled();

    fireEvent.change(hexInput, { target: { value: '#12ab34' } });
    fireEvent.click(screen.getByText(/PHANTOM \(Phantom\)/).closest('button')!);
    fireEvent.click(screen.getByText('Apply Style'));
    expect(onApply).toHaveBeenCalledWith({
      color: '#12ab34',
      aciIndex: null,
      lineType: 'PHANTOM',
    });

    // Escape closes without applying & Tab focus trap wraps cleanly
    cleanup();
    onClose.mockReset();
    render(
      createElement(AciColorLinetypeModal, {
        onApply,
        onClose,
      })
    );
    const closeBtn = screen.getByText('Đóng');
    closeBtn.focus();
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'ACI Color & Linetype Picker' }), {
      key: 'Tab',
    });
    expect(document.activeElement).not.toBe(closeBtn);
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'ACI Color & Linetype Picker' }), {
      key: 'Escape',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
