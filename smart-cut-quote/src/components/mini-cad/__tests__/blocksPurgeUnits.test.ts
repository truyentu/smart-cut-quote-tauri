import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ArcEntity,
  CADEntity,
  CircleEntity,
  LineEntity,
  PolylineEntity,
} from '../../../lib/dxf-editor/types';
import {
  asStoreCadEntity,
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
  type RayCadEntity,
  type SplineCadEntity,
  type TextCadEntity,
  type XLineCadEntity,
} from '../cadEntities';
import {
  computeInsertBoundingBox,
  createBlockInsert,
  defineBlock,
  expandInsertPrimitives,
  explodeInsertEntity,
} from '../blockEngine';
import { BlockDialog } from '../BlockDialog';
import { createLayer, getLayerDocument, makeCurrent } from '../layerDocument';
import {
  INCH_TO_MM,
  applyPurgeSelection,
  auditPurgeableItems,
  convertImperialInchToMm,
  updateUnitsConfig,
} from '../purgeUnitsEngine';
import { PurgeUnitsModal } from '../PurgeUnitsModal';

afterEach(cleanup);

const base = {
  layer: '0',
  color: '#a4e7c2',
  visible: true,
  locked: false,
};

function makeLine(
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  extra: Partial<LineEntity> & { lineType?: string; lineWeight?: string } = {}
): LineEntity {
  return {
    id,
    type: 'LINE',
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    ...base,
    ...extra,
  };
}

function makeCircle(
  id: string,
  cx: number,
  cy: number,
  radius: number,
  extra: Partial<CircleEntity> & { lineType?: string; lineWeight?: string } = {}
): CircleEntity {
  return {
    id,
    type: 'CIRCLE',
    center: { x: cx, y: cy },
    radius,
    ...base,
    ...extra,
  };
}

function makeArc(
  id: string,
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
  extra: Partial<ArcEntity> & { lineType?: string; lineWeight?: string } = {}
): ArcEntity {
  return {
    id,
    type: 'ARC',
    center: { x: cx, y: cy },
    radius,
    startAngle,
    endAngle,
    ...base,
    ...extra,
  };
}

function makePoly(
  id: string,
  vertices: PolylineEntity['vertices'],
  closed = false,
  extra: Partial<PolylineEntity> & { lineType?: string; lineWeight?: string } = {}
): PolylineEntity {
  return {
    id,
    type: 'POLYLINE',
    vertices,
    closed,
    ...base,
    ...extra,
  };
}

describe('blockEngine (#25 F-BLOCK-INSERT-EXPLODE)', () => {
  it('defines a named block with primitives translated relative to basePoint across convert/retain/delete modes', () => {
    const circle = makeCircle('c1', 50, 40, 8, { layer: '0', color: 'ByBlock' });
    const line = makeLine('l1', 40, 40, 60, 40, { layer: 'ETCH', color: '#ffff00' });
    const existing = new Map<string, BlockDefinition>();

    const convertRes = defineBlock({
      name: 'FASTENER_M8',
      basePoint: { x: 50, y: 40 },
      sourceEntities: [circle, line],
      mode: 'convert',
      existingBlocks: existing,
      insertLayer: 'CUT',
      insertColor: '#ff0000',
    });

    expect(convertRes.block.name).toBe('FASTENER_M8');
    expect(convertRes.block.basePoint).toEqual({ x: 0, y: 0 });
    expect(convertRes.block.entities).toHaveLength(2);
    const localCircle = convertRes.block.entities[0] as CircleEntity;
    const localLine = convertRes.block.entities[1] as LineEntity;
    expect(localCircle.center).toEqual({ x: 0, y: 0 });
    expect(localLine.start).toEqual({ x: -10, y: 0 });
    expect(localLine.end).toEqual({ x: 10, y: 0 });

    // Source entities remain unmutated
    expect(circle.center).toEqual({ x: 50, y: 40 });
    expect(convertRes.removedSourceIds).toEqual(['c1', 'l1']);
    expect(convertRes.createdInsert).not.toBeNull();
    expect(convertRes.createdInsert?.blockName).toBe('FASTENER_M8');
    expect(convertRes.createdInsert?.position).toEqual({ x: 50, y: 40 });
    expect(convertRes.createdInsert?.layer).toBe('CUT');
    expect(convertRes.nextBlocks.has('FASTENER_M8')).toBe(true);

    // Retain mode keeps sources and creates no insert
    const retainRes = defineBlock({
      name: 'FASTENER_RETAIN',
      basePoint: { x: 50, y: 40 },
      sourceEntities: [circle],
      mode: 'retain',
      existingBlocks: convertRes.nextBlocks,
      insertLayer: 'CUT',
      insertColor: '#ff0000',
    });
    expect(retainRes.removedSourceIds).toEqual([]);
    expect(retainRes.createdInsert).toBeNull();

    // Delete mode removes sources and creates no insert
    const deleteRes = defineBlock({
      name: 'FASTENER_DELETE',
      basePoint: { x: 50, y: 40 },
      sourceEntities: [circle],
      mode: 'delete',
      existingBlocks: retainRes.nextBlocks,
      insertLayer: 'CUT',
      insertColor: '#ff0000',
    });
    expect(deleteRes.removedSourceIds).toEqual(['c1']);
    expect(deleteRes.createdInsert).toBeNull();
  });

  it('rejects invalid/duplicate names, empty/locked sources, cyclic references, and zero/tiny scales', () => {
    const line = makeLine('l1', 0, 0, 10, 0);
    const existing = new Map<string, BlockDefinition>();
    const defined = defineBlock({
      name: 'Bolt_01',
      basePoint: { x: 0, y: 0 },
      sourceEntities: [line],
      mode: 'retain',
      existingBlocks: existing,
      insertLayer: '0',
      insertColor: '#a4e7c2',
    });

    // Invalid name characters & empty name
    expect(() =>
      defineBlock({
        name: 'bad name!',
        basePoint: { x: 0, y: 0 },
        sourceEntities: [line],
        mode: 'convert',
        existingBlocks: defined.nextBlocks,
        insertLayer: '0',
        insertColor: '#a4e7c2',
      })
    ).toThrow(/Tên Block không hợp lệ/);

    // Case-insensitive duplicate
    expect(() =>
      defineBlock({
        name: 'bolt_01',
        basePoint: { x: 0, y: 0 },
        sourceEntities: [line],
        mode: 'convert',
        existingBlocks: defined.nextBlocks,
        insertLayer: '0',
        insertColor: '#a4e7c2',
      })
    ).toThrow(/đã tồn tại/);

    // Empty or locked sources
    expect(() =>
      defineBlock({
        name: 'EmptyBlock',
        basePoint: { x: 0, y: 0 },
        sourceEntities: [],
        mode: 'convert',
        existingBlocks: defined.nextBlocks,
        insertLayer: '0',
        insertColor: '#a4e7c2',
      })
    ).toThrow(/ít nhất 1 đối tượng/);

    expect(() =>
      defineBlock({
        name: 'LockedBlock',
        basePoint: { x: 0, y: 0 },
        sourceEntities: [{ ...line, locked: true }],
        mode: 'convert',
        existingBlocks: defined.nextBlocks,
        insertLayer: '0',
        insertColor: '#a4e7c2',
      })
    ).toThrow(/không bị khóa/);

    // Self-referential cycle rejection
    const selfInsert: InsertCadEntity = {
      id: 'ins-self',
      type: 'INSERT',
      blockName: 'Cyclic_A',
      position: { x: 0, y: 0 },
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      ...base,
    };
    expect(() =>
      defineBlock({
        name: 'Cyclic_A',
        basePoint: { x: 0, y: 0 },
        sourceEntities: [selfInsert],
        mode: 'retain',
        existingBlocks: defined.nextBlocks,
        insertLayer: '0',
        insertColor: '#a4e7c2',
      })
    ).toThrow(/cycle|vòng/i);

    // Zero and tiny insert scale rejection
    expect(() =>
      createBlockInsert({
        blockName: 'Bolt_01',
        position: { x: 10, y: 20 },
        scaleX: 0,
        rotationDeg: 0,
        existingBlocks: defined.nextBlocks,
        layer: '0',
        color: '#ffffff',
      })
    ).toThrow(/Scale/i);

    expect(() =>
      createBlockInsert({
        blockName: 'Bolt_01',
        position: { x: 10, y: 20 },
        scaleX: 1e-5,
        rotationDeg: 0,
        existingBlocks: defined.nextBlocks,
        layer: '0',
        color: '#ffffff',
      })
    ).toThrow(/Scale/i);

    // Missing block name
    expect(() =>
      createBlockInsert({
        blockName: 'NO_SUCH_BLOCK',
        position: { x: 0, y: 0 },
        scaleX: 1,
        rotationDeg: 0,
        existingBlocks: defined.nextBlocks,
        layer: '0',
        color: '#ffffff',
      })
    ).toThrow(/Không tìm thấy/);
  });

  it('expands & explodes INSERT with scale/rotation, AutoCAD Layer 0 & ByBlock inheritance, non-uniform CIRCLE->ELLIPSE, and mirrored ARC/bulge', () => {
    const circle0 = makeCircle('c0', 0, 0, 10, {
      layer: '0',
      color: 'ByBlock',
      lineType: 'ByBlock',
      lineWeight: 'ByBlock',
    });
    const arcConcrete = makeArc('a1', 0, 0, 20, 0, Math.PI / 2, {
      layer: 'ETCH',
      color: '#00ff00',
    });
    const bulgedPoly = makePoly(
      'p1',
      [
        { x: 0, y: 0, bulge: 0.5 },
        { x: 20, y: 0 },
      ],
      false,
      { layer: '0', color: 'ByBlock' }
    );

    const { nextBlocks } = defineBlock({
      name: 'SYM_A',
      basePoint: { x: 0, y: 0 },
      sourceEntities: [circle0, arcConcrete, bulgedPoly],
      mode: 'retain',
      existingBlocks: new Map(),
      insertLayer: 'CUT',
      insertColor: '#ff0000',
    });

    // 1. Uniform scaled + 90 deg rotated insert with concrete layer/style
    const insRotated = createBlockInsert({
      blockName: 'SYM_A',
      position: { x: 100, y: 50 },
      scaleX: 2,
      scaleY: 2,
      rotationDeg: 90,
      existingBlocks: nextBlocks,
      layer: 'FASTENERS',
      color: '#ff0000',
      lineType: 'Dashed',
      lineWeight: '0.50',
    });

    const exploded = explodeInsertEntity(insRotated, nextBlocks);
    expect(exploded).toHaveLength(3);
    // Fresh UUIDs distinct from insert id
    const uniqueIds = new Set(exploded.map((e) => e.id));
    expect(uniqueIds.size).toBe(3);
    expect(uniqueIds.has(insRotated.id)).toBe(false);

    // Layer 0 + ByBlock inherited from insert
    const expCircle = exploded[0] as CircleEntity & { lineType?: string; lineWeight?: string };
    expect(expCircle.type).toBe('CIRCLE');
    expect(expCircle.layer).toBe('FASTENERS');
    expect(expCircle.color).toBe('#ff0000');
    expect(expCircle.lineType).toBe('Dashed');
    expect(expCircle.lineWeight).toBe('0.50');
    expect(expCircle.center.x).toBeCloseTo(100, 6);
    expect(expCircle.center.y).toBeCloseTo(50, 6);
    expect(expCircle.radius).toBeCloseTo(20, 6);

    // Concrete layer & explicit color preserved
    const expArc = exploded[1] as ArcEntity;
    expect(expArc.type).toBe('ARC');
    expect(expArc.layer).toBe('ETCH');
    expect(expArc.color).toBe('#00ff00');
    expect(expArc.radius).toBeCloseTo(40, 6);
    expect(expArc.startAngle).toBeCloseTo(Math.PI / 2, 6);
    expect(expArc.endAngle).toBeCloseTo(Math.PI, 6);

    // Bulge preserved under uniform rotation+scale, endpoints rotated +90 deg
    const expPoly = exploded[2] as PolylineEntity;
    expect(expPoly.vertices[0].x).toBeCloseTo(100, 6);
    expect(expPoly.vertices[0].y).toBeCloseTo(50, 6);
    expect(expPoly.vertices[1].x).toBeCloseTo(100, 6);
    expect(expPoly.vertices[1].y).toBeCloseTo(90, 6);
    expect(expPoly.vertices[0].bulge).toBeCloseTo(0.5, 6);

    // 2. Non-uniform scale converts CIRCLE -> ELLIPSE
    const insNonUniform = createBlockInsert({
      blockName: 'SYM_A',
      position: { x: 0, y: 0 },
      scaleX: 3,
      scaleY: 1,
      rotationDeg: 0,
      existingBlocks: nextBlocks,
      layer: 'CUT',
      color: '#a4e7c2',
    });
    const nuExpanded = expandInsertPrimitives(insNonUniform, nextBlocks);
    const nuEllipse = nuExpanded[0] as EllipseCadEntity;
    expect(nuEllipse.type).toBe('ELLIPSE');
    expect(Math.hypot(nuEllipse.majorAxis.x, nuEllipse.majorAxis.y)).toBeCloseTo(30, 6);
    expect(nuEllipse.ratio).toBeCloseTo(1 / 3, 6);

    // 3. Mirrored scale (-1, 1) reverses ARC sweep endpoints & negates polyline bulge
    const insMirrored = createBlockInsert({
      blockName: 'SYM_A',
      position: { x: 0, y: 0 },
      scaleX: -1,
      scaleY: 1,
      rotationDeg: 0,
      existingBlocks: nextBlocks,
      layer: 'CUT',
      color: '#a4e7c2',
    });
    const mirExpanded = expandInsertPrimitives(insMirrored, nextBlocks);
    const mirArc = mirExpanded[1] as ArcEntity;
    expect(mirArc.type).toBe('ARC');
    // Original Q1 (0 -> pi/2) mirrored across Y-axis becomes Q2 (pi/2 -> pi)
    expect(mirArc.startAngle).toBeCloseTo(Math.PI / 2, 6);
    expect(mirArc.endAngle).toBeCloseTo(Math.PI, 6);
    const mirPoly = mirExpanded[2] as PolylineEntity;
    expect(mirPoly.vertices[0].bulge).toBeCloseTo(-0.5, 6);
  });

  it('expands nested INSERT references and computes accurate world bounding box', () => {
    const innerLine = makeLine('il1', 0, 0, 10, 0, { layer: '0', color: 'ByBlock' });
    const innerDef = defineBlock({
      name: 'INNER',
      basePoint: { x: 0, y: 0 },
      sourceEntities: [innerLine],
      mode: 'retain',
      existingBlocks: new Map(),
      insertLayer: '0',
      insertColor: 'ByBlock',
    });

    const childInsert = createBlockInsert({
      blockName: 'INNER',
      position: { x: 10, y: 0 },
      scaleX: 2,
      rotationDeg: 0,
      existingBlocks: innerDef.nextBlocks,
      layer: '0',
      color: 'ByBlock',
    });

    const outerDef = defineBlock({
      name: 'OUTER',
      basePoint: { x: 0, y: 0 },
      sourceEntities: [childInsert],
      mode: 'retain',
      existingBlocks: innerDef.nextBlocks,
      insertLayer: 'CUT',
      insertColor: '#00ffff',
    });

    const rootInsert = createBlockInsert({
      blockName: 'OUTER',
      position: { x: 5, y: 10 },
      scaleX: 1,
      rotationDeg: 0,
      existingBlocks: outerDef.nextBlocks,
      layer: 'ASSEMBLY',
      color: '#00ffff',
    });

    const expanded = expandInsertPrimitives(rootInsert, outerDef.nextBlocks);
    expect(expanded).toHaveLength(1);
    const nestedLine = expanded[0] as LineEntity;
    expect(nestedLine.layer).toBe('ASSEMBLY');
    expect(nestedLine.color).toBe('#00ffff');
    expect(nestedLine.start).toEqual({ x: 15, y: 10 });
    expect(nestedLine.end).toEqual({ x: 35, y: 10 });

    const bbox = computeInsertBoundingBox(rootInsert, outerDef.nextBlocks);
    expect(bbox).toEqual({ minX: 15, minY: 10, maxX: 35, maxY: 10 });
  });
});

describe('purgeUnitsEngine (#26 F-PURGE-UNITS)', () => {
  it('audits purgeable layers/blocks while protecting 0, Defpoints, currentLayer, xref, model refs, and block refs', () => {
    let entityMap = new Map<string, CADEntity>();
    const modelLine = makeLine('m1', 0, 0, 100, 0, { layer: '0' });
    entityMap.set(modelLine.id, modelLine);

    // Create layers: CurrentEmpty, ModelUsed, BlockUsed, UnusedA, Defpoints, and an Xref layer
    entityMap = createLayer(entityMap, 'Defpoints', { color: '#ffffff' });
    entityMap = createLayer(entityMap, 'CurrentEmpty', { color: '#00ffff' });
    entityMap = createLayer(entityMap, 'BlockUsed', { color: '#ff00ff' });
    entityMap = createLayer(entityMap, 'UnusedA', { color: '#ff0000' });

    const layerDoc0 = getLayerDocument(entityMap);
    const findLayerId = (name: string) =>
      [...layerDoc0.layers.values()].find((l) => l.name === name)!.id;

    const currentEmptyId = findLayerId('CurrentEmpty');
    const blockUsedId = findLayerId('BlockUsed');
    const unusedAId = findLayerId('UnusedA');

    entityMap = makeCurrent(entityMap, currentEmptyId);
    const baseLayerDoc = getLayerDocument(entityMap);
    // Add an external xref layer for protection check
    const layersWithXref = new Map(baseLayerDoc.layers);
    layersWithXref.set('XREF|WALL', {
      id: 'XREF|WALL',
      name: 'XREF|WALL',
      color: '#ffffff',
      lineType: 'Continuous',
      lineWeight: '0.25',
      on: true,
      frozen: false,
      locked: false,
      external: true,
      reserved: false,
    });
    const layerDoc = { ...baseLayerDoc, layers: layersWithXref };

    // Define blocks: UsedBlock (referenced by INSERT), ChildBlock (referenced by UsedBlock), UnusedBlock
    const childDef: BlockDefinition = {
      name: 'ChildBlock',
      basePoint: { x: 0, y: 0 },
      entities: [makeCircle('bc1', 0, 0, 5, { layer: blockUsedId })],
    };
    const usedDef: BlockDefinition = {
      name: 'UsedBlock',
      basePoint: { x: 0, y: 0 },
      entities: [
        {
          id: 'nested-child',
          type: 'INSERT',
          blockName: 'ChildBlock',
          position: { x: 10, y: 0 },
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          ...base,
        },
      ],
    };
    const unusedDef: BlockDefinition = {
      name: 'UnusedBlock',
      basePoint: { x: 0, y: 0 },
      entities: [makeLine('ub1', 0, 0, 10, 0, { layer: '0' })],
    };

    const blocks = new Map<string, BlockDefinition>([
      ['ChildBlock', childDef],
      ['UsedBlock', usedDef],
      ['UnusedBlock', unusedDef],
    ]);

    const modelInsert: InsertCadEntity = {
      id: 'ins-1',
      type: 'INSERT',
      blockName: 'UsedBlock',
      position: { x: 20, y: 20 },
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      ...base,
    };
    entityMap.set(modelInsert.id, asStoreCadEntity(modelInsert));

    const auxDoc: CadAuxDocument = {
      ...createDefaultCadAuxDocument(),
      blocks,
    };

    const audit = auditPurgeableItems(entityMap, layerDoc, auxDoc);
    expect(audit.purgeableLayers.map((l) => l.name)).toEqual(['UnusedA']);
    expect(audit.purgeableBlocks.map((b) => b.name)).toEqual(['UnusedBlock']);
    expect(audit.totalPurgeableCount).toBe(2);

    const protectedNames = audit.protectedItems.map((p) => p.name);
    expect(protectedNames).toContain('0');
    expect(protectedNames).toContain('Defpoints');
    expect(protectedNames).toContain('CurrentEmpty');
    expect(protectedNames).toContain('BlockUsed');
    expect(protectedNames).toContain('XREF|WALL');
    expect(protectedNames).toContain('UsedBlock');
    expect(protectedNames).toContain('ChildBlock');

    // Attempt to purge protected items only -> guaranteed no-op!
    const noOpRes = applyPurgeSelection(
      entityMap,
      layerDoc,
      auxDoc,
      ['0', currentEmptyId, blockUsedId, 'XREF|WALL'],
      ['UsedBlock', 'ChildBlock']
    );
    expect(noOpRes.noOp).toBe(true);
    expect(noOpRes.nextLayerDoc).toBe(layerDoc);
    expect(noOpRes.nextAuxDoc).toBe(auxDoc);

    // Purge eligible items -> removes UnusedA and UnusedBlock immutably
    const purgeRes = applyPurgeSelection(
      entityMap,
      layerDoc,
      auxDoc,
      [unusedAId, '0'],
      ['UnusedBlock', 'UsedBlock']
    );
    expect(purgeRes.noOp).toBe(false);
    expect(purgeRes.purgedLayerCount).toBe(1);
    expect(purgeRes.purgedBlockCount).toBe(1);
    expect(purgeRes.nextLayerDoc.layers.has(unusedAId)).toBe(false);
    expect(purgeRes.nextLayerDoc.layers.has('0')).toBe(true);
    expect(purgeRes.nextAuxDoc.blocks.has('UnusedBlock')).toBe(false);
    expect(purgeRes.nextAuxDoc.blocks.has('UsedBlock')).toBe(true);
    // Originals untouched
    expect(layerDoc.layers.has(unusedAId)).toBe(true);
    expect(auxDoc.blocks.has('UnusedBlock')).toBe(true);
  });

  it('scales all unlocked entity types and block definitions by exact 25.4 (Inch -> mm) preserving bulge and skipping locked entities', () => {
    const line = makeLine('l1', 1, 2, 5, 2);
    const lockedLine = makeLine('l-lock', 1, 1, 2, 1, { locked: true });
    const circle = makeCircle('c1', 2, 3, 1);
    const arc = makeArc('a1', 0, 0, 2, 0, Math.PI / 2);
    const poly = makePoly(
      'p1',
      [
        { x: 0, y: 0, bulge: 0.41421356 },
        { x: 4, y: 0 },
      ],
      false
    );
    const ellipse: EllipseCadEntity = {
      id: 'e1',
      type: 'ELLIPSE',
      center: { x: 1, y: 1 },
      majorAxis: { x: 2, y: 0 },
      ratio: 0.5,
      startParam: 0,
      endParam: 2 * Math.PI,
      ...base,
    };
    const spline: SplineCadEntity = {
      id: 's1',
      type: 'SPLINE',
      degree: 3,
      controlPoints: [
        { x: 0, y: 0 },
        { x: 1, y: 2 },
        { x: 2, y: 0 },
      ],
      fitPoints: [
        { x: 0, y: 0 },
        { x: 2, y: 0 },
      ],
      closed: false,
      ...base,
    };
    const xline: XLineCadEntity = {
      id: 'xl1',
      type: 'XLINE',
      origin: { x: 2, y: 3 },
      direction: { x: 1, y: 0 },
      ...base,
      cncIntent: 'non-cut',
    };
    const ray: RayCadEntity = {
      id: 'r1',
      type: 'RAY',
      origin: { x: 1, y: 4 },
      direction: { x: 0, y: 1 },
      ...base,
      cncIntent: 'non-cut',
    };
    const text: TextCadEntity = {
      id: 't1',
      type: 'TEXT',
      position: { x: 1, y: 2 },
      text: 'Thép SS400',
      height: 0.25,
      rotation: 0.5,
      ...base,
    };
    const mtext: MTextCadEntity = {
      id: 'mt1',
      type: 'MTEXT',
      position: { x: 3, y: 4 },
      text: 'Ghi chú',
      height: 0.2,
      width: 2,
      rotation: 0,
      ...base,
    };
    const dimLin: DimensionCadEntity = {
      id: 'd1',
      type: 'DIMENSION',
      kind: 'linear',
      defPoint1: { x: 0, y: 0 },
      defPoint2: { x: 4, y: 0 },
      textPosition: { x: 2, y: 1 },
      measurement: 4,
      ...base,
    };
    const dimAng: DimensionCadEntity = {
      id: 'd2',
      type: 'DIMENSION',
      kind: 'angular',
      defPoint1: { x: 0, y: 0 },
      defPoint2: { x: 2, y: 0 },
      defPoint3: { x: 0, y: 2 },
      textPosition: { x: 1, y: 1 },
      measurement: 90,
      ...base,
    };
    const mleader: MLeaderCadEntity = {
      id: 'ml1',
      type: 'MLEADER',
      vertices: [
        { x: 1, y: 1 },
        { x: 2, y: 2 },
      ],
      text: 'Hole',
      textPosition: { x: 3, y: 2 },
      height: 0.25,
      arrowSize: 0.1,
      ...base,
    };
    const hatch: HatchCadEntity = {
      id: 'h1',
      type: 'HATCH',
      pattern: 'ANSI31',
      scale: 1,
      angle: 0,
      loops: [
        {
          closed: true,
          vertices: [
            { x: 0, y: 0 },
            { x: 2, y: 0 },
            { x: 2, y: 2 },
            { x: 0, y: 2 },
          ],
        },
      ],
      ...base,
    };
    const insert: InsertCadEntity = {
      id: 'ins1',
      type: 'INSERT',
      blockName: 'B_INCH',
      position: { x: 3, y: 4 },
      scaleX: 2,
      scaleY: 2,
      rotation: 0,
      ...base,
    };

    const blockDef: BlockDefinition = {
      name: 'B_INCH',
      basePoint: { x: 1, y: 0.5 },
      entities: [makeCircle('bc', 2, 0.5, 0.5)],
    };

    const auxDoc: CadAuxDocument = {
      ...createDefaultCadAuxDocument(),
      blocks: new Map([['B_INCH', blockDef]]),
      units: { unit: 'inch', precision: 3, mirrtext: 0 },
    };

    const all: AnyCadEntity[] = [
      line,
      lockedLine,
      circle,
      arc,
      poly,
      ellipse,
      spline,
      xline,
      ray,
      text,
      mtext,
      dimLin,
      dimAng,
      mleader,
      hatch,
      insert,
    ];

    const res = convertImperialInchToMm(all, auxDoc);
    expect(res.scaledCount).toBe(all.length - 1);
    expect(res.skippedLockedCount).toBe(1);
    expect(res.scaledBlockCount).toBe(1);
    expect(res.nextAuxDoc.units.unit).toBe('mm');
    expect(res.nextAuxDoc.units.precision).toBe(3);

    const byId = new Map(res.scaledEntities.map((e) => [e.id, e]));
    expect((byId.get('l1') as LineEntity).end.x).toBeCloseTo(5 * INCH_TO_MM, 8);
    expect((byId.get('l-lock') as LineEntity).end.x).toBe(2); // locked untouched
    expect((byId.get('c1') as CircleEntity).radius).toBeCloseTo(25.4, 8);
    expect((byId.get('a1') as ArcEntity).endAngle).toBeCloseTo(Math.PI / 2, 8);
    expect((byId.get('p1') as PolylineEntity).vertices[0].bulge).toBeCloseTo(0.41421356, 8);
    expect((byId.get('p1') as PolylineEntity).vertices[1].x).toBeCloseTo(4 * 25.4, 8);
    expect((byId.get('e1') as EllipseCadEntity).majorAxis.x).toBeCloseTo(2 * 25.4, 8);
    expect((byId.get('s1') as SplineCadEntity).controlPoints[1].y).toBeCloseTo(2 * 25.4, 8);
    expect((byId.get('xl1') as XLineCadEntity).origin.x).toBeCloseTo(2 * 25.4, 8);
    expect((byId.get('xl1') as XLineCadEntity).direction).toEqual({ x: 1, y: 0 });
    expect((byId.get('r1') as RayCadEntity).origin.y).toBeCloseTo(4 * 25.4, 8);
    expect((byId.get('t1') as TextCadEntity).height).toBeCloseTo(0.25 * 25.4, 8);
    expect((byId.get('mt1') as MTextCadEntity).width).toBeCloseTo(2 * 25.4, 8);
    expect((byId.get('d1') as DimensionCadEntity).measurement).toBeCloseTo(4 * 25.4, 8);
    expect((byId.get('d2') as DimensionCadEntity).measurement).toBe(90); // angular unchanged
    expect((byId.get('ml1') as MLeaderCadEntity).arrowSize).toBeCloseTo(0.1 * 25.4, 8);
    expect((byId.get('h1') as HatchCadEntity).scale).toBeCloseTo(25.4, 8);
    expect((byId.get('ins1') as InsertCadEntity).position).toEqual({
      x: 3 * 25.4,
      y: 4 * 25.4,
    });
    // INSERT scaleX/scaleY NOT double-scaled
    expect((byId.get('ins1') as InsertCadEntity).scaleX).toBe(2);

    const scaledBlock = res.nextAuxDoc.blocks.get('B_INCH')!;
    expect(scaledBlock.basePoint).toEqual({ x: 25.4, y: 12.7 });
    expect((scaledBlock.entities[0] as CircleEntity).radius).toBeCloseTo(12.7, 8);

    // Rejects overflow beyond ±1e6 mm atomically
    const hugeLine = makeLine('huge', 0, 0, 50000, 0);
    expect(() => convertImperialInchToMm([hugeLine], auxDoc)).toThrow(/1\.000\.000 mm/);

    // updateUnitsConfig no-op & mutation check
    const sameUnits = updateUnitsConfig(auxDoc, { unit: 'inch', precision: 3 });
    expect(sameUnits.noOp).toBe(true);
    const updatedUnits = updateUnitsConfig(auxDoc, { precision: 4 });
    expect(updatedUnits.noOp).toBe(false);
    expect(updatedUnits.nextAuxDoc.units.precision).toBe(4);
  });
});

describe('BlockDialog & PurgeUnitsModal UI contracts', () => {
  it('BlockDialog supports Define Block and Insert Block tabs with validation error banner', () => {
    const onDefineBlock = vi.fn();
    const onInsertBlock = vi.fn();
    const onClose = vi.fn();
    const line = makeLine('l1', 0, 0, 20, 0);
    const existing = new Map<string, BlockDefinition>([
      ['EXISTING_BLK', { name: 'EXISTING_BLK', basePoint: { x: 0, y: 0 }, entities: [line] }],
    ]);

    render(
      createElement(BlockDialog, {
        blocks: existing,
        selectedEntities: [line],
        defaultLayer: '0',
        defaultColor: '#a4e7c2',
        onDefineBlock,
        onInsertBlock,
        onClose,
      })
    );

    expect(screen.getByRole('dialog', { name: 'Blocks & Inserts' })).toBeTruthy();

    // Empty name triggers alert
    fireEvent.click(screen.getByRole('button', { name: 'Create Block' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Tên Block/);
    expect(onDefineBlock).not.toHaveBeenCalled();

    // Valid name submits Define Block
    fireEvent.change(screen.getByLabelText('Block Name'), { target: { value: 'FLANGE_M10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Block' }));
    expect(onDefineBlock).toHaveBeenCalledTimes(1);
    expect(onDefineBlock.mock.calls[0][0].block.name).toBe('FLANGE_M10');

    // Switch to Insert Block tab & test zero scale validation
    fireEvent.click(screen.getByRole('tab', { name: 'Insert Block (I)' }));
    fireEvent.change(screen.getByLabelText('Scale'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Insert Block' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Scale/i);
    expect(onInsertBlock).not.toHaveBeenCalled();

    // Valid scale & rotation submits Insert Block
    fireEvent.change(screen.getByLabelText('Scale'), { target: { value: '1.5' } });
    fireEvent.change(screen.getByLabelText('Rotation (deg)'), { target: { value: '45' } });
    fireEvent.change(screen.getByLabelText('Insert X'), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText('Insert Y'), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Insert Block' }));
    expect(onInsertBlock).toHaveBeenCalledTimes(1);
    expect(onInsertBlock.mock.calls[0][0].position).toEqual({ x: 30, y: 40 });
    expect(onInsertBlock.mock.calls[0][0].scaleX).toBe(1.5);
  });

  it('PurgeUnitsModal renders Purge (PU) and Units (UN) tabs and triggers callbacks cleanly', async () => {
    let entityMap = new Map<string, CADEntity>();
    entityMap.set('l1', makeLine('l1', 0, 0, 50, 0, { layer: '0' }));
    entityMap = createLayer(entityMap, 'StaleLayer', { color: '#ff0000' });
    const layerDoc = getLayerDocument(entityMap);
    const auxDoc: CadAuxDocument = {
      ...createDefaultCadAuxDocument(),
      blocks: new Map([
        ['UnusedBlk', { name: 'UnusedBlk', basePoint: { x: 0, y: 0 }, entities: [] }],
      ]),
      units: { unit: 'inch', precision: 2, mirrtext: 0 },
    };

    const onPurge = vi.fn();
    const onUpdateUnits = vi.fn();
    const onConvertInchToMm = vi.fn();
    const onClose = vi.fn();

    render(
      createElement(PurgeUnitsModal, {
        entities: entityMap,
        layerDoc,
        auxDoc,
        onPurge,
        onUpdateUnits,
        onConvertInchToMm,
        onClose,
      })
    );

    expect(screen.getByRole('dialog', { name: 'Purge & Drawing Units' })).toBeTruthy();
    expect(screen.getByText(/StaleLayer/)).toBeTruthy();
    expect(screen.getByText(/UnusedBlk/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Purge Checked' }));
    expect(onPurge).toHaveBeenCalledTimes(1);
    expect(onPurge.mock.calls[0][0].purgedLayerCount).toBe(1);
    expect(onPurge.mock.calls[0][0].purgedBlockCount).toBe(1);

    fireEvent.click(screen.getByRole('tab', { name: 'Units (UN)' }));
    fireEvent.change(screen.getByLabelText('Units'), { target: { value: 'mm' } });
    fireEvent.change(screen.getByLabelText('Precision'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply Units' }));
    expect(onUpdateUnits).toHaveBeenCalledWith({ unit: 'mm', precision: 4, mirrtext: 0 });

    fireEvent.click(screen.getByRole('button', { name: 'Convert Inch → mm (×25.4)' }));
    await waitFor(() => expect(onConvertInchToMm).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/25\.4/));
  });
});
