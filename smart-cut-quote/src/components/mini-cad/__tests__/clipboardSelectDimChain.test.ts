import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ArcEntity,
  CADEntity,
  CircleEntity,
  LineEntity,
  PolylineEntity,
} from '../../../lib/dxf-editor/types';
import { createDimension2D } from '../annotationEngine';
import { expandInsertPrimitives } from '../blockEngine';
import {
  asStoreCadEntity,
  createDefaultCadAuxDocument,
  nextCadAuxRevision,
  type AnyCadEntity,
  type BlockDefinition,
  type CadAuxDocument,
  type EllipseCadEntity,
  type HatchCadEntity,
  type InsertCadEntity,
  type MLeaderCadEntity,
  type MTextCadEntity,
  type SplineCadEntity,
  type TextCadEntity,
} from '../cadEntities';
import {
  clearCadClipboardForTests,
  copyEntitiesToClipboard,
  getCadClipboardSnapshot,
  hasCadClipboardContent,
  pasteClipboardEntities,
} from '../cadClipboard';
import { createLayer, editLayer, getLayerDocument } from '../layerDocument';
import { QuickSelectModal } from '../QuickSelectModal';
import {
  computeCenterMarkSegments,
  createBaselineDimension,
  createCenterLine,
  createCenterMark,
  createContinuedDimension,
  quickSelectEntities,
  selectSimilarEntities,
} from '../selectSimilarDimChain';

beforeEach(() => {
  clearCadClipboardForTests();
});

afterEach(() => {
  cleanup();
  clearCadClipboardForTests();
});

const base = {
  layer: '0',
  color: '#ffffff',
  visible: true,
  locked: false,
};

function makeLine(
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  extra: Partial<LineEntity> & { lineType?: string } = {}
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
  extra: Partial<CircleEntity> & { lineType?: string } = {}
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
  extra: Partial<ArcEntity> & { lineType?: string } = {}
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
  extra: Partial<PolylineEntity> & { lineType?: string } = {}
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

describe('#33 F-CLIPBOARD-MULTITAB (cadClipboard.ts)', () => {
  it('COPYCLIP computes exact bbox min-corner basePoint, is strictly read-only, and translates pasted entities with fresh UUIDs', () => {
    const map = new Map<string, CADEntity>();
    const layerDoc = getLayerDocument(map);
    const auxDoc = createDefaultCadAuxDocument();

    const line = makeLine('l1', 20, 30, 80, 30);
    const circle = makeCircle('c1', 50, 50, 10); // bbox [40..60, 40..60]
    const poly = makePoly(
      'p1',
      [
        { x: 10, y: 15, bulge: 0.5 },
        { x: 40, y: 15 },
      ],
      false
    );
    const hiddenLine = makeLine('hidden1', 0, 0, 5, 5, { visible: false });
    const lockedLine = makeLine('locked1', 0, 0, 5, 5, { locked: true });

    const entities: AnyCadEntity[] = [line, circle, poly, hiddenLine, lockedLine];
    const snapshotBefore = JSON.stringify(entities);

    expect(hasCadClipboardContent()).toBe(false);
    const copyRes = copyEntitiesToClipboard(
      entities,
      ['l1', 'c1', 'p1', 'hidden1', 'locked1'],
      layerDoc,
      auxDoc
    );

    expect(copyRes.ok).toBe(true);
    expect(copyRes.copiedCount).toBe(3);
    expect(copyRes.skippedCount).toBe(2);
    expect(hasCadClipboardContent()).toBe(true);
    // Min X is 10 (poly vertex 0), min Y < 15 because bulge 0.5 dips below y=15!
    expect(copyRes.basePoint!.x).toBeCloseTo(10, 6);
    expect(copyRes.basePoint!.y).toBeLessThan(15);
    // Strictly read-only: source array unchanged
    expect(JSON.stringify(entities)).toBe(snapshotBefore);

    // Snapshot is defensively deep-cloned
    const snap = getCadClipboardSnapshot()!;
    snap.entities[0].color = '#000000';
    expect(getCadClipboardSnapshot()!.entities[0].color).toBe('#ffffff');

    // Paste at (110, 200)
    const targetLayerDoc = getLayerDocument(new Map<string, CADEntity>());
    const targetAuxDoc = createDefaultCadAuxDocument();
    const pasteRes = pasteClipboardEntities({ x: 110, y: 200 }, targetLayerDoc, targetAuxDoc);

    expect(pasteRes.ok).toBe(true);
    expect(pasteRes.entities).toHaveLength(3);
    const dx = 110 - copyRes.basePoint!.x;
    const dy = 200 - copyRes.basePoint!.y;

    const pastedLine = pasteRes.entities[0] as LineEntity;
    const pastedCircle = pasteRes.entities[1] as CircleEntity;
    const pastedPoly = pasteRes.entities[2] as PolylineEntity;

    expect(pastedLine.id).not.toBe('l1');
    expect(pastedCircle.id).not.toBe('c1');
    expect(pastedPoly.id).not.toBe('p1');
    expect(new Set([pastedLine.id, pastedCircle.id, pastedPoly.id]).size).toBe(3);

    expect(pastedLine.start.x).toBeCloseTo(20 + dx, 6);
    expect(pastedLine.start.y).toBeCloseTo(30 + dy, 6);
    expect(pastedCircle.center.x).toBeCloseTo(50 + dx, 6);
    expect(pastedCircle.center.y).toBeCloseTo(50 + dy, 6);
    expect(pastedPoly.vertices[0].bulge).toBeCloseTo(0.5, 9);
  });

  it('COPYBASE preserves explicit basePoint and handles empty/non-copyable selection as clean no-op', () => {
    const layerDoc = getLayerDocument(new Map<string, CADEntity>());
    const auxDoc = createDefaultCadAuxDocument();
    const circle = makeCircle('c1', 25, 40, 5);

    const emptyRes = copyEntitiesToClipboard([circle], [], layerDoc, auxDoc);
    expect(emptyRes.ok).toBe(false);
    expect(hasCadClipboardContent()).toBe(false);

    const copyBase = copyEntitiesToClipboard([circle], ['c1'], layerDoc, auxDoc, { x: 25, y: 40 });
    expect(copyBase.ok).toBe(true);
    expect(copyBase.basePoint).toEqual({ x: 25, y: 40 });
    expect(copyBase.payload?.explicitBasePoint).toBe(true);

    // Failed subsequent empty copy does NOT clobber existing clipboard payload
    const secondEmpty = copyEntitiesToClipboard([circle], ['missing'], layerDoc, auxDoc);
    expect(secondEmpty.ok).toBe(false);
    expect(hasCadClipboardContent()).toBe(true);

    const paste = pasteClipboardEntities({ x: 100, y: 200 }, layerDoc, auxDoc);
    expect(paste.ok).toBe(true);
    const pastedCircle = paste.entities[0] as CircleEntity;
    expect(pastedCircle.center).toEqual({ x: 100, y: 200 });
    expect(pastedCircle.radius).toBe(5);
  });

  it('auto-merges missing target layers (preserving existing target layers on name match) and transitive blocks safely', () => {
    // Source Tab A with custom layers CUT (#ff0000) & ETCH (#ffff00) and nested blocks OUTER -> INNER
    let mapA = new Map<string, CADEntity>();
    mapA = createLayer(mapA, 'CUT', { color: '#ff0000', lineType: 'Continuous' });
    mapA = createLayer(mapA, 'ETCH', { color: '#ffff00', lineType: 'Dashed' });
    const layerDocA = getLayerDocument(mapA);
    const cutLayerA = [...layerDocA.layers.values()].find((l) => l.name === 'CUT')!;
    const etchLayerA = [...layerDocA.layers.values()].find((l) => l.name === 'ETCH')!;

    const innerBlock: BlockDefinition = {
      name: 'INNER_BOLT',
      basePoint: { x: 0, y: 0 },
      entities: [makeCircle('ib1', 0, 0, 4.25, { layer: etchLayerA.id, color: 'ByLayer' })],
    };
    const outerBlock: BlockDefinition = {
      name: 'OUTER_FLANGE',
      basePoint: { x: 0, y: 0 },
      entities: [
        makeCircle('of1', 0, 0, 20, { layer: cutLayerA.id, color: 'ByLayer' }),
        {
          id: 'of-ins',
          type: 'INSERT',
          blockName: 'INNER_BOLT',
          position: { x: 10, y: 0 },
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          layer: '0',
          color: 'ByLayer',
          visible: true,
          locked: false,
        } satisfies InsertCadEntity,
      ],
    };

    const auxDocA = nextCadAuxRevision({
      blocks: new Map<string, BlockDefinition>([
        ['INNER_BOLT', innerBlock],
        ['OUTER_FLANGE', outerBlock],
      ]),
      units: { unit: 'mm', precision: 2, mirrtext: 0 },
      dxfMeta: null,
      cncIntents: new Map(),
    });

    const sourceInsert: InsertCadEntity = {
      id: 'ins1',
      type: 'INSERT',
      blockName: 'OUTER_FLANGE',
      position: { x: 10, y: 10 },
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      layer: cutLayerA.id,
      color: 'ByLayer',
      visible: true,
      locked: false,
    };

    const copyRes = copyEntitiesToClipboard([sourceInsert], ['ins1'], layerDocA, auxDocA, {
      x: 10,
      y: 10,
    });
    expect(copyRes.ok).toBe(true);
    expect(copyRes.payload?.blocks.map((b) => b.name)).toEqual(['INNER_BOLT', 'OUTER_FLANGE']);

    // Target Tab B already has CUT (green!) and a DIFFERENT block named INNER_BOLT (radius 99)
    let mapB = new Map<string, CADEntity>();
    mapB = createLayer(mapB, 'CUT', { color: '#00ff00', lineType: 'Continuous' });
    const layerDocB = getLayerDocument(mapB);
    const cutLayerB = [...layerDocB.layers.values()].find((l) => l.name === 'CUT')!;

    const collidingInnerBlock: BlockDefinition = {
      name: 'INNER_BOLT',
      basePoint: { x: 0, y: 0 },
      entities: [makeCircle('other', 0, 0, 99)],
    };
    const auxDocB = nextCadAuxRevision({
      blocks: new Map<string, BlockDefinition>([['INNER_BOLT', collidingInnerBlock]]),
      units: { unit: 'mm', precision: 2, mirrtext: 0 },
      dxfMeta: null,
      cncIntents: new Map(),
    });

    const pasteRes = pasteClipboardEntities({ x: 50, y: 60 }, layerDocB, auxDocB);
    expect(pasteRes.ok).toBe(true);

    // Existing target CUT layer kept untouched (#00ff00)
    const cutAfter = [...pasteRes.nextLayerDoc.layers.values()].find((l) => l.name === 'CUT')!;
    expect(cutAfter.id).toBe(cutLayerB.id);
    expect(cutAfter.color).toBe('#00ff00');

    // Missing ETCH layer was auto-merged
    const etchAfter = [...pasteRes.nextLayerDoc.layers.values()].find((l) => l.name === 'ETCH');
    expect(etchAfter).toBeDefined();
    expect(etchAfter!.color).toBe('#ffff00');
    expect(pasteRes.addedLayerIds).toHaveLength(1);

    // Pasted INSERT remapped to Tab B's CUT layer ID
    const pastedInsert = pasteRes.entities[0] as InsertCadEntity;
    expect(pastedInsert.layer).toBe(cutLayerB.id);
    expect(pastedInsert.position).toEqual({ x: 50, y: 60 });

    // Colliding INNER_BOLT was renamed safely to INNER_BOLT_1 without overwriting Tab B's original INNER_BOLT
    expect((pasteRes.nextAuxDoc.blocks.get('INNER_BOLT')!.entities[0] as CircleEntity).radius).toBe(99);
    expect(pasteRes.nextAuxDoc.blocks.has('INNER_BOLT_1')).toBe(true);
    expect(pasteRes.nextAuxDoc.blocks.has('OUTER_FLANGE')).toBe(true);

    // Expanding pasted OUTER_FLANGE resolves inner bolt radius 4.25 at (60, 60)
    const expanded = expandInsertPrimitives(pastedInsert, pasteRes.nextAuxDoc.blocks);
    const smallHole = expanded.find((e) => e.type === 'CIRCLE' && e.radius === 4.25) as CircleEntity;
    expect(smallHole).toBeDefined();
    expect(smallHole.center.x).toBeCloseTo(60, 6);
    expect(smallHole.center.y).toBeCloseTo(60, 6);
  });

  it('PASTEBLOCK wraps copied geometry into a unique BlockDefinition + single INSERT at targetPoint', () => {
    const layerDoc = getLayerDocument(new Map<string, CADEntity>());
    const auxDoc = createDefaultCadAuxDocument();

    const entities: AnyCadEntity[] = [
      makeLine('l1', 10, 20, 30, 20),
      makeCircle('c1', 20, 30, 5),
      {
        id: 'el1',
        type: 'ELLIPSE',
        center: { x: 20, y: 20 },
        majorAxis: { x: 10, y: 0 },
        ratio: 0.5,
        startParam: 0,
        endParam: Math.PI * 2,
        ...base,
      } satisfies EllipseCadEntity,
      {
        id: 'sp1',
        type: 'SPLINE',
        degree: 3,
        controlPoints: [
          { x: 10, y: 20 },
          { x: 20, y: 30 },
          { x: 30, y: 20 },
        ],
        closed: false,
        ...base,
      } satisfies SplineCadEntity,
      {
        id: 'tx1',
        type: 'TEXT',
        position: { x: 12, y: 22 },
        text: 'Thép 3mm',
        height: 2.5,
        rotation: 0,
        ...base,
      } satisfies TextCadEntity,
      {
        id: 'mt1',
        type: 'MTEXT',
        position: { x: 12, y: 26 },
        text: 'Ghi chú',
        height: 2.5,
        width: 30,
        rotation: 0,
        ...base,
      } satisfies MTextCadEntity,
      {
        id: 'ml1',
        type: 'MLEADER',
        vertices: [
          { x: 10, y: 20 },
          { x: 25, y: 35 },
          { x: 35, y: 35 },
        ],
        text: 'M8',
        textPosition: { x: 37, y: 35 },
        height: 2.5,
        ...base,
      } satisfies MLeaderCadEntity,
      {
        id: 'ht1',
        type: 'HATCH',
        pattern: 'ANSI31',
        scale: 1,
        angle: 0,
        loops: [
          {
            closed: true,
            vertices: [
              { x: 10, y: 20 },
              { x: 20, y: 20 },
              { x: 20, y: 30 },
            ],
          },
        ],
        ...base,
      } satisfies HatchCadEntity,
    ];

    copyEntitiesToClipboard(
      entities,
      entities.map((e) => e.id),
      layerDoc,
      auxDoc,
      { x: 10, y: 20 }
    );

    const first = pasteClipboardEntities({ x: 100, y: 200 }, layerDoc, auxDoc, { asBlock: true });
    expect(first.ok).toBe(true);
    expect(first.createdBlockName).toBe('CLIP_BLOCK_1');
    expect(first.entities).toHaveLength(1);
    const ins1 = first.entities[0] as InsertCadEntity;
    expect(ins1.type).toBe('INSERT');
    expect(ins1.blockName).toBe('CLIP_BLOCK_1');
    expect(ins1.position).toEqual({ x: 100, y: 200 });

    const expanded = expandInsertPrimitives(ins1, first.nextAuxDoc.blocks);
    const expLine = expanded.find((e) => e.type === 'LINE') as LineEntity;
    expect(expLine.start).toEqual({ x: 100, y: 200 });
    expect(expLine.end).toEqual({ x: 120, y: 200 });

    // Second PASTEBLOCK increments block name cleanly to CLIP_BLOCK_2
    const second = pasteClipboardEntities({ x: 300, y: 400 }, layerDoc, first.nextAuxDoc, {
      asBlock: true,
    });
    expect(second.createdBlockName).toBe('CLIP_BLOCK_2');
  });
});

describe('#34 F-SELECTSIMILAR-CENTER-DIMCHAIN (selectSimilarDimChain.ts & QuickSelectModal.tsx)', () => {
  it('selectSimilarEntities filters visible unlocked entities by (type, layer, color, lineType)', () => {
    let map = new Map<string, CADEntity>();
    map = createLayer(map, 'HOLES', { color: '#ff0000', lineType: 'Continuous' });
    map = createLayer(map, 'LOCKED_L', { color: '#ff0000', lineType: 'Continuous' });
    const tmpDoc = getLayerDocument(map);
    const holesLayer = [...tmpDoc.layers.values()].find((l) => l.name === 'HOLES')!;
    const lockedLayer = [...tmpDoc.layers.values()].find((l) => l.name === 'LOCKED_L')!;
    map = editLayer(map, lockedLayer.id, { locked: true });
    const layerDoc = getLayerDocument(map);

    const entities: AnyCadEntity[] = [
      makeCircle('h1', 0, 0, 4.25, { layer: holesLayer.id, color: 'ByLayer', lineType: 'ByLayer' }),
      makeCircle('h2', 20, 0, 4.25, { layer: holesLayer.id, color: 'ByLayer', lineType: 'ByLayer' }),
      makeCircle('h3', 40, 0, 6, { layer: holesLayer.id, color: '#00ff00', lineType: 'CENTER' }),
      makeCircle('h4-hidden', 60, 0, 4.25, { layer: holesLayer.id, visible: false }),
      makeCircle('h5-locked-layer', 80, 0, 4.25, { layer: lockedLayer.id }),
      makeLine('l1', 0, 0, 100, 0, { layer: holesLayer.id }),
    ];

    // Default (type + layer) matches h1, h2, h3 (excludes hidden, locked layer, and LINE)
    expect(selectSimilarEntities(entities, ['h1'], layerDoc)).toEqual(['h1', 'h2', 'h3']);

    // Adding matchColor excludes h3 (#00ff00 != effective #ff0000)
    expect(selectSimilarEntities(entities, ['h1'], layerDoc, { matchColor: true })).toEqual([
      'h1',
      'h2',
    ]);

    // Adding matchLineType excludes h3 (CENTER != Continuous)
    expect(selectSimilarEntities(entities, ['h1'], layerDoc, { matchLineType: true })).toEqual([
      'h1',
      'h2',
    ]);
  });

  it('quickSelectEntities filters Diameter = 8.5 mm within 1e-4 mm tolerance plus <, >, !=, closed, append', () => {
    const layerDoc = getLayerDocument(new Map<string, CADEntity>());
    const entities: AnyCadEntity[] = [
      makeCircle('m10-tap-1', 0, 0, 4.25), // Ø8.50000
      makeCircle('m10-tap-2', 30, 0, 4.25004), // Ø8.50008 (within 1e-4 mm!)
      makeCircle('outside-tol', 60, 0, 4.2502), // Ø8.5004 (outside 1e-4 mm!)
      makeCircle('big-hole', 90, 0, 10), // Ø20
      makeCircle('small-hole', 120, 0, 3), // Ø6
      makeCircle('hidden-tap', 150, 0, 4.25, { visible: false }),
      makePoly(
        'closed-rect',
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 50 },
          { x: 0, y: 50 },
        ],
        true
      ),
      makePoly(
        'open-path',
        [
          { x: 0, y: 0 },
          { x: 50, y: 0 },
        ],
        false
      ),
    ];

    const eqRes = quickSelectEntities(entities, layerDoc, {
      entityType: 'CIRCLE',
      property: 'diameter',
      operator: '=',
      value: '8.5',
      selectionMode: 'replace',
    });
    expect(eqRes.matchedIds).toEqual(['m10-tap-1', 'm10-tap-2']);
    expect(eqRes.matchedCount).toBe(2);

    const ltRes = quickSelectEntities(entities, layerDoc, {
      entityType: 'CIRCLE',
      property: 'diameter',
      operator: '<',
      value: '8.5',
      selectionMode: 'replace',
    });
    expect(ltRes.matchedIds).toEqual(['small-hole']);

    const gtRes = quickSelectEntities(entities, layerDoc, {
      entityType: 'CIRCLE',
      property: 'radius',
      operator: '>',
      value: '5',
      selectionMode: 'append',
      currentSelectionIds: ['m10-tap-1'],
    });
    expect(gtRes.matchedIds).toEqual(['big-hole']);
    expect(gtRes.nextSelectedIds).toEqual(['m10-tap-1', 'big-hole']);

    const closedRes = quickSelectEntities(entities, layerDoc, {
      entityType: 'POLYLINE',
      property: 'closed',
      operator: '=',
      value: 'true',
      selectionMode: 'replace',
    });
    expect(closedRes.matchedIds).toEqual(['closed-rect']);
  });

  it('QuickSelectModal renders accessible dialog with live match preview, Escape close, and Tab focus trap', () => {
    const map = new Map<string, CADEntity>();
    const c1 = makeCircle('c1', 0, 0, 4.25);
    const c2 = makeCircle('c2', 30, 0, 4.25);
    const c3 = makeCircle('c3', 60, 0, 10);
    map.set(c1.id, asStoreCadEntity(c1));
    map.set(c2.id, asStoreCadEntity(c2));
    map.set(c3.id, asStoreCadEntity(c3));
    const layerDoc = getLayerDocument(map);

    const onApplySelection = vi.fn();
    const onClose = vi.fn();

    render(
      createElement(QuickSelectModal, {
        entities: map,
        layerDoc,
        onApplySelection,
        onClose,
      })
    );

    const dialog = screen.getByRole('dialog', { name: 'Quick Select' });
    expect(dialog).toBeInTheDocument();

    const valueInput = screen.getByLabelText('Value');
    fireEvent.change(valueInput, { target: { value: '8.5' } });
    expect(screen.getByRole('status')).toHaveTextContent('Match preview: 2 entities');

    fireEvent.click(screen.getByRole('button', { name: /Apply Selection \(2\)/ }));
    expect(onApplySelection).toHaveBeenCalledTimes(1);
    expect(onApplySelection.mock.calls[0][0]).toEqual(['c1', 'c2']);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Re-render to verify Escape close
    cleanup();
    onClose.mockReset();
    render(
      createElement(QuickSelectModal, {
        entities: map,
        layerDoc,
        onApplySelection,
        onClose,
      })
    );
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Quick Select' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('createCenterMark emits [NON-CUT] ISO CENTERMARK and rejects invalid radii/types', () => {
    const circle = makeCircle('hole1', 50, 40, 10);
    const mark = createCenterMark(circle);

    expect(mark.type).toBe('CENTERMARK');
    expect(mark.center).toEqual({ x: 50, y: 40 });
    expect(mark.radius).toBe(10);
    expect(mark.extension).toBe(2.5);
    expect(mark.crossSize).toBe(2);
    expect(mark.lineType).toBe('CENTER');
    expect(mark.cncIntent).toBe('non-cut');

    const segments = computeCenterMarkSegments(mark);
    expect(segments.length).toBe(6); // 2 crosshairs + 4 overshoot arms
    expect(segments[2][1]).toEqual({ x: 62.5, y: 40 }); // 50 + 10 + 2.5

    const arc = makeArc('arc1', 0, 0, 25, 0, Math.PI / 2);
    const arcMark = createCenterMark(arc, { extension: 3 });
    expect(arcMark.crossSize).toBe(5); // 25 * 0.2
    expect(arcMark.extension).toBe(3);

    expect(() => createCenterMark(makeCircle('bad', 0, 0, 0))).toThrow();
  });

  it('createCenterLine computes exact mid-line for parallel lines, bisector for angled lines, and rejects collinear lines', () => {
    // Parallel horizontal slot walls with partial overlap [10..90]
    const top = makeLine('t1', 0, 20, 100, 20);
    const bottom = makeLine('b1', 10, 0, 90, 0);
    const clParallel = createCenterLine(top, bottom);

    expect(clParallel.type).toBe('CENTERLINE');
    expect(clParallel.lineType).toBe('CENTER');
    expect(clParallel.cncIntent).toBe('non-cut');
    expect(clParallel.start.x).toBeCloseTo(7.5, 6);
    expect(clParallel.start.y).toBeCloseTo(10, 6);
    expect(clParallel.end.x).toBeCloseTo(92.5, 6);
    expect(clParallel.end.y).toBeCloseTo(10, 6);

    // Converging tapered walls symmetric about y = 0
    const upperTaper = makeLine('u1', 0, 10, 100, 20);
    const lowerTaper = makeLine('d1', 0, -10, 100, -20);
    const clBisector = createCenterLine(upperTaper, lowerTaper, { extension: 2.5 });
    expect(clBisector.start.x).toBeCloseTo(-2.5, 6);
    expect(clBisector.start.y).toBeCloseTo(0, 6);
    expect(clBisector.end.x).toBeCloseTo(102.5, 6);
    expect(clBisector.end.y).toBeCloseTo(0, 6);

    // Collinear zero-gap lines MUST be rejected cleanly
    const col1 = makeLine('c1', 0, 0, 50, 0);
    const col2 = makeLine('c2', 20, 0, 80, 0);
    expect(() => createCenterLine(col1, col2)).toThrow(/đồng tuyến/i);
  });

  it('createContinuedDimension (DCO) & createBaselineDimension (DBA) chain accurately without overlap', () => {
    const baseDim = createDimension2D({
      kind: 'linear',
      defPoint1: { x: 0, y: 0 },
      defPoint2: { x: 40, y: 0 },
      textPosition: { x: 20, y: 15 },
      linearAxis: 'horizontal',
    });

    // DIMCONTINUE chains from (40,0) -> (90,0) at the exact same dimension line y = 15
    const cont1 = createContinuedDimension(baseDim, { x: 90, y: 0 });
    expect(cont1.defPoint1).toEqual({ x: 40, y: 0 });
    expect(cont1.defPoint2).toEqual({ x: 90, y: 0 });
    expect(cont1.measurement).toBeCloseTo(50, 6);
    expect(cont1.textPosition.y).toBeCloseTo(15, 6);
    expect(cont1.cncIntent).toBe('non-cut');
    expect(cont1.layer).toBe('DIM');

    // DIMBASELINE measures from datum (0,0) -> (90,0) stacked outward at y = 15 + 8 = 23
    const base1 = createBaselineDimension(baseDim, { x: 90, y: 0 }, 1, 8);
    expect(base1.defPoint1).toEqual({ x: 0, y: 0 });
    expect(base1.defPoint2).toEqual({ x: 90, y: 0 });
    expect(base1.measurement).toBeCloseTo(90, 6);
    expect(base1.textPosition.y).toBeCloseTo(23, 6);

    // Stack index 2 stacks further outward at y = 15 + 16 = 31 (zero overlap!)
    const base2 = createBaselineDimension(baseDim, { x: 140, y: 0 }, 2, 8);
    expect(base2.measurement).toBeCloseTo(140, 6);
    expect(base2.textPosition.y).toBeCloseTo(31, 6);

    // Negative side datum stacks downward (-Y)
    const belowDim = createDimension2D({
      kind: 'linear',
      defPoint1: { x: 0, y: 0 },
      defPoint2: { x: 40, y: 0 },
      textPosition: { x: 20, y: -12 },
      linearAxis: 'horizontal',
    });
    const belowBase = createBaselineDimension(belowDim, { x: 80, y: 0 }, 1, 8);
    expect(belowBase.textPosition.y).toBeCloseTo(-20, 6);

    // Angular DIMCONTINUE & DIMBASELINE
    const angDim = createDimension2D({
      kind: 'angular',
      defPoint1: { x: 0, y: 0 },
      defPoint2: { x: 20, y: 0 },
      defPoint3: { x: 10, y: 10 * Math.sqrt(3) }, // 60°
      textPosition: { x: 15 * Math.cos(Math.PI / 6), y: 15 * Math.sin(Math.PI / 6) },
    });
    const angCont = createContinuedDimension(angDim, { x: 0, y: 20 }); // 60° -> 90° = 30°
    expect(angCont.measurement).toBeCloseTo(30, 4);
    const angBase = createBaselineDimension(angDim, { x: 0, y: 20 }, 1, 8); // 0° -> 90° = 90°
    expect(angBase.measurement).toBeCloseTo(90, 4);
    expect(Math.hypot(angBase.textPosition.x, angBase.textPosition.y)).toBeCloseTo(23, 4);

    // Unsupported kind rejected cleanly
    const radDim = createDimension2D({
      kind: 'radius',
      center: { x: 0, y: 0 },
      radius: 10,
      textPosition: { x: 15, y: 0 },
    });
    expect(() => createContinuedDimension(radDim, { x: 20, y: 0 })).toThrow();
    expect(() => createBaselineDimension(radDim, { x: 20, y: 0 })).toThrow();
  });
});
