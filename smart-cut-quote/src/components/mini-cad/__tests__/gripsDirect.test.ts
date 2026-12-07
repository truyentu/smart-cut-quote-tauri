import { describe, expect, it } from 'vitest';
import type {
  ArcEntity,
  CADEntity,
  CircleEntity,
  LineEntity,
  Point2D,
  PolylineEntity,
} from '../../../lib/dxf-editor/types';
import { arcPoint, arcSweep } from '../curveGeometry';
import {
  GRIP_ARC_SWEEP_MAX,
  GRIP_ARC_SWEEP_MIN,
  applyGripTarget,
  bulgeSegmentMidpoint,
  computeColdGrips,
  pickColdGrip,
} from '../gripsController';
import { createLayer, editLayer, getLayerDocument } from '../layerDocument';

type StyledLine = LineEntity & { lineType?: string; lineWeight?: string; handle?: string };
type BulgedPolyline = PolylineEntity & { vertices: Array<Point2D & { bulge?: number }> };

const makeLine = (id: string, x1: number, y1: number, x2: number, y2: number, extra: Partial<StyledLine> = {}): StyledLine => ({
  id,
  type: 'LINE',
  start: { x: x1, y: y1 },
  end: { x: x2, y: y2 },
  layer: '0',
  color: '#a4e7c2',
  visible: true,
  locked: false,
  ...extra,
});

const makeCircle = (id: string, cx: number, cy: number, radius: number, extra: Partial<CircleEntity> = {}): CircleEntity => ({
  id,
  type: 'CIRCLE',
  center: { x: cx, y: cy },
  radius,
  layer: '0',
  color: '#a4e7c2',
  visible: true,
  locked: false,
  ...extra,
});

const makeArc = (
  id: string,
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
  extra: Partial<ArcEntity> = {},
): ArcEntity => ({
  id,
  type: 'ARC',
  center: { x: cx, y: cy },
  radius,
  startAngle,
  endAngle,
  layer: '0',
  color: '#a4e7c2',
  visible: true,
  locked: false,
  ...extra,
});

describe('computeColdGrips guards & generation', () => {
  it('emits zero grips when tool is not select, modal is open, or selection count is 0 or > 50', () => {
    const l1 = makeLine('l1', 0, 0, 100, 0);
    const map = new Map<string, CADEntity>([[l1.id, l1]]);

    expect(computeColdGrips({ entities: map, selectedIds: new Set(['l1']), activeTool: 'line' })).toEqual([]);
    expect(computeColdGrips({ entities: map, selectedIds: new Set(['l1']), activeTool: 'select', modalOpen: true })).toEqual([]);
    expect(computeColdGrips({ entities: map, selectedIds: new Set(), activeTool: 'select' })).toEqual([]);

    const many = new Map<string, CADEntity>();
    const ids50 = new Set<string>();
    const ids51 = new Set<string>();
    for (let i = 0; i < 51; i += 1) {
      const entity = makeLine(`l-${i}`, i, 0, i + 10, 0);
      many.set(entity.id, entity);
      if (i < 50) ids50.add(entity.id);
      ids51.add(entity.id);
    }
    expect(computeColdGrips({ entities: many, selectedIds: ids50, activeTool: 'select' })).toHaveLength(150);
    expect(computeColdGrips({ entities: many, selectedIds: ids51, activeTool: 'select' })).toEqual([]);
  });

  it('emits zero grips for invisible, locked, Locked-layer, Off/Frozen-layer, Xref-layer, and masked entities', () => {
    const normal = makeLine('ok', 0, 0, 40, 0);
    const hidden = makeLine('hidden', 0, 10, 40, 10, { visible: false });
    const entityLocked = makeLine('elock', 0, 20, 40, 20, { locked: true });
    const xref = makeLine('xref', 0, 30, 40, 30, { layer: 'REF|WALL' });

    let map = new Map<string, CADEntity>([
      [normal.id, normal],
      [hidden.id, hidden],
      [entityLocked.id, entityLocked],
      [xref.id, xref],
    ]);

    map = createLayer(map, 'LOCKED_LAYER', {});
    const lockedLayerId = [...getLayerDocument(map).layers.values()].find(l => l.name === 'LOCKED_LAYER')!.id;
    map = editLayer(map, lockedLayerId, { locked: true });

    map = createLayer(map, 'OFF_LAYER', {});
    const offLayerId = [...getLayerDocument(map).layers.values()].find(l => l.name === 'OFF_LAYER')!.id;
    map = editLayer(map, offLayerId, { on: false });

    map = createLayer(map, 'FROZEN_LAYER', {});
    const frozenLayerId = [...getLayerDocument(map).layers.values()].find(l => l.name === 'FROZEN_LAYER')!.id;
    map = editLayer(map, frozenLayerId, { frozen: true });

    const onLocked = makeLine('on-locked', 0, 40, 40, 40, { layer: lockedLayerId });
    const onOff = makeLine('on-off', 0, 50, 40, 50, { layer: offLayerId });
    const onFrozen = makeLine('on-frozen', 0, 60, 40, 60, { layer: frozenLayerId });
    map.set(onLocked.id, onLocked);
    map.set(onOff.id, onOff);
    map.set(onFrozen.id, onFrozen);

    const allIds = new Set([...map.keys()]);
    const grips = computeColdGrips({ entities: map, selectedIds: allIds, activeTool: 'select' });
    expect(grips).toHaveLength(3);
    expect(grips.every(g => g.entityId === 'ok')).toBe(true);

    // View mask (e.g. LAYISO) hiding 'ok' also suppresses its grips
    const masked = computeColdGrips({
      entities: map,
      selectedIds: new Set(['ok']),
      activeTool: 'select',
      isVisible: () => false,
    });
    expect(masked).toEqual([]);
  });

  it('computes exact cold grips for LINE, CIRCLE, ARC (including wrap-around), and bulged POLYLINE', () => {
    const line = makeLine('l', 0, 0, 40, 20);
    const circle = makeCircle('c', 50, 60, 18);
    const arc = makeArc('a', 100, 100, 20, (7 * Math.PI) / 4, Math.PI / 4); // 315° -> 45° CCW, mid at 0° = (120, 100)
    const poly: BulgedPolyline = {
      id: 'p',
      type: 'POLYLINE',
      vertices: [
        { x: 0, y: 0, bulge: 1 }, // CCW semicircle to (10, 0) -> midpoint (5, -5)
        { x: 10, y: 0, bulge: -1 }, // CW semicircle to (10, 10) -> midpoint (5, 5)
        { x: 10, y: 10 },
      ],
      closed: true,
      layer: '0',
      color: '#a4e7c2',
      visible: true,
      locked: false,
    };

    const map = new Map<string, CADEntity>([
      [line.id, line],
      [circle.id, circle],
      [arc.id, arc],
      [poly.id, poly],
    ]);

    const grips = computeColdGrips({ entities: map, selectedIds: new Set(['l', 'c', 'a', 'p']), activeTool: 'select' });

    const byEntity = (id: string) => grips.filter(g => g.entityId === id);

    expect(byEntity('l')).toHaveLength(3);
    expect(byEntity('l').find(g => g.kind === 'midpoint')?.point).toEqual({ x: 20, y: 10 });

    const cGrips = byEntity('c');
    expect(cGrips).toHaveLength(5);
    expect(cGrips.filter(g => g.kind === 'quadrant').map(g => g.point)).toEqual([
      { x: 68, y: 60 },
      { x: 50, y: 78 },
      { x: 32, y: 60 },
      { x: 50, y: 42 },
    ]);

    const aGrips = byEntity('a');
    expect(aGrips).toHaveLength(4);
    const aMid = aGrips.find(g => g.kind === 'arc-mid')!;
    expect(aMid.point.x).toBeCloseTo(120, 9);
    expect(aMid.point.y).toBeCloseTo(100, 9);

    const pGrips = byEntity('p');
    expect(pGrips.filter(g => g.kind === 'vertex')).toHaveLength(3);
    const segMids = pGrips.filter(g => g.kind === 'seg-mid');
    expect(segMids).toHaveLength(3);
    expect(segMids[0].point.x).toBeCloseTo(5, 9);
    expect(segMids[0].point.y).toBeCloseTo(-5, 9);
    expect(segMids[1].point.x).toBeCloseTo(5, 9);
    expect(segMids[1].point.y).toBeCloseTo(5, 9);
    expect(segMids[2].point).toEqual({ x: 5, y: 5 });

    // Standalone quarter-arc bulge check: tan(π/8) = sqrt(2) - 1
    const qMid = bulgeSegmentMidpoint({ x: 0, y: 0 }, { x: 10, y: 0 }, Math.SQRT2 - 1);
    expect(qMid.x).toBeCloseTo(5, 9);
    expect(qMid.y).toBeCloseTo(-5 * (Math.SQRT2 - 1), 9);
  });
});

describe('pickColdGrip', () => {
  it('picks closest grip within screen-space aperture at zoom 1 and zoom 10', () => {
    const line = makeLine('l', 20, 20, 60, 20);
    const map = new Map<string, CADEntity>([[line.id, line]]);
    const grips = computeColdGrips({ entities: map, selectedIds: new Set(['l']), activeTool: 'select' });

    expect(pickColdGrip(grips, { x: 20, y: 27.9 }, 1, 8)?.kind).toBe('start');
    expect(pickColdGrip(grips, { x: 20, y: 28.1 }, 1, 8)).toBeNull();
    expect(pickColdGrip(grips, { x: 40, y: 20.79 }, 10, 8)?.kind).toBe('midpoint');
    expect(pickColdGrip(grips, { x: 40, y: 20.81 }, 10, 8)).toBeNull();
  });
});

describe('applyGripTarget', () => {
  it('returns noOp: true with original entity reference for <= 1e-9 mm movement', () => {
    const line = makeLine('l', 0, 0, 50, 0);
    const grips = computeColdGrips({ entities: new Map([[line.id, line]]), selectedIds: new Set(['l']), activeTool: 'select' });
    const endGrip = grips.find(g => g.kind === 'end')!;

    const res = applyGripTarget(line, endGrip, { x: 50 + 5e-10, y: 0 });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.noOp).toBe(true);
      expect(res.entity).toBe(line);
    }
  });

  it('stretches LINE endpoints, translates midpoint, enforces length > 1e-7, and preserves metadata', () => {
    const line = makeLine('l-meta', 0, 0, 40, 0, {
      layer: 'CUT',
      color: '#ff0000',
      lineType: 'Dashed',
      lineWeight: '0.50',
      handle: 'H-99',
    });
    const grips = computeColdGrips({ entities: new Map([[line.id, line]]), selectedIds: new Set([line.id]), activeTool: 'select' });

    const stretchEnd = applyGripTarget(line, grips.find(g => g.kind === 'end')!, { x: 80, y: 10 });
    expect(stretchEnd.ok).toBe(true);
    if (stretchEnd.ok) {
      expect(stretchEnd.noOp).toBe(false);
      expect(stretchEnd.entity).toMatchObject({
        id: 'l-meta',
        layer: 'CUT',
        color: '#ff0000',
        lineType: 'Dashed',
        lineWeight: '0.50',
        handle: 'H-99',
        start: { x: 0, y: 0 },
        end: { x: 80, y: 10 },
      });
    }

    const moveMid = applyGripTarget(line, grips.find(g => g.kind === 'midpoint')!, { x: 25, y: 15 });
    expect(moveMid.ok).toBe(true);
    if (moveMid.ok && moveMid.entity.type === 'LINE') {
      expect(moveMid.entity.start).toEqual({ x: 5, y: 15 });
      expect(moveMid.entity.end).toEqual({ x: 45, y: 15 });
    }

    const collapse = applyGripTarget(line, grips.find(g => g.kind === 'end')!, { x: 1e-8, y: 0 });
    expect(collapse.ok).toBe(false);

    const outOfBounds = applyGripTarget(line, grips.find(g => g.kind === 'end')!, { x: 1e6 + 1, y: 0 });
    expect(outOfBounds.ok).toBe(false);
  });

  it('translates CIRCLE center and resizes quadrant with radius guards', () => {
    const circle = makeCircle('c1', 10, 20, 18);
    const grips = computeColdGrips({ entities: new Map([[circle.id, circle]]), selectedIds: new Set(['c1']), activeTool: 'select' });

    const moved = applyGripTarget(circle, grips.find(g => g.kind === 'center')!, { x: 30, y: 40 });
    expect(moved.ok).toBe(true);
    if (moved.ok && moved.entity.type === 'CIRCLE') {
      expect(moved.entity.center).toEqual({ x: 30, y: 40 });
      expect(moved.entity.radius).toBe(18);
    }

    const resized = applyGripTarget(circle, grips.find(g => g.kind === 'quadrant' && g.index === 0)!, { x: 38, y: 20 });
    expect(resized.ok).toBe(true);
    if (resized.ok && resized.entity.type === 'CIRCLE') {
      expect(resized.entity.center).toEqual({ x: 10, y: 20 });
      expect(resized.entity.radius).toBeCloseTo(28, 9);
    }

    expect(applyGripTarget(circle, grips.find(g => g.kind === 'quadrant')!, { x: 10, y: 20 }).ok).toBe(false);
    expect(applyGripTarget(circle, grips.find(g => g.kind === 'quadrant')!, { x: 10 + 1e6, y: 20 }).ok).toBe(false);
  });

  it('updates ARC via center translation and 3-point start/mid/end recomputation with sweep and collinearity guards', () => {
    const arc = makeArc('a1', 0, 0, 10, 0, Math.PI);
    const grips = computeColdGrips({ entities: new Map([[arc.id, arc]]), selectedIds: new Set(['a1']), activeTool: 'select' });

    const translated = applyGripTarget(arc, grips.find(g => g.kind === 'center')!, { x: 20, y: -5 });
    expect(translated.ok).toBe(true);
    if (translated.ok && translated.entity.type === 'ARC') {
      expect(translated.entity.center).toEqual({ x: 20, y: -5 });
      expect(translated.entity.radius).toBe(10);
      expect(translated.entity.startAngle).toBe(0);
      expect(translated.entity.endAngle).toBe(Math.PI);
    }

    // Pull arc-mid outward to (0, 20) -> center (0, 7.5), radius 12.5, passes through (10,0), (0,20), (-10,0)
    const pulled = applyGripTarget(arc, grips.find(g => g.kind === 'arc-mid')!, { x: 0, y: 20 });
    expect(pulled.ok).toBe(true);
    if (pulled.ok && pulled.entity.type === 'ARC') {
      expect(pulled.entity.center.x).toBeCloseTo(0, 7);
      expect(pulled.entity.center.y).toBeCloseTo(7.5, 7);
      expect(pulled.entity.radius).toBeCloseTo(12.5, 7);
      const sw = arcSweep(pulled.entity);
      expect(sw).toBeGreaterThan(GRIP_ARC_SWEEP_MIN);
      expect(sw).toBeLessThan(GRIP_ARC_SWEEP_MAX);
      const midPt = arcPoint(pulled.entity, pulled.entity.startAngle + sw / 2);
      expect(midPt.x).toBeCloseTo(0, 6);
      expect(midPt.y).toBeCloseTo(20, 6);
    }

    // Collinear arc-mid at (0, 0) must be rejected
    expect(applyGripTarget(arc, grips.find(g => g.kind === 'arc-mid')!, { x: 0, y: 0 }).ok).toBe(false);

    // Move start endpoint cleanly
    const movedStart = applyGripTarget(arc, grips.find(g => g.kind === 'start')!, { x: 10, y: 5 });
    expect(movedStart.ok).toBe(true);
    if (movedStart.ok && movedStart.entity.type === 'ARC') {
      const pStart = arcPoint(movedStart.entity, movedStart.entity.startAngle);
      const pEnd = arcPoint(movedStart.entity, movedStart.entity.endAngle);
      const endpoints = [pStart, pEnd];
      expect(endpoints.some(p => Math.hypot(p.x - 10, p.y - 5) < 1e-6)).toBe(true);
      expect(endpoints.some(p => Math.hypot(p.x + 10, p.y) < 1e-6)).toBe(true);
    }
  });

  it('moves POLYLINE vertex and translates segment while preserving bulge and preventing adjacent collapse', () => {
    const poly: BulgedPolyline = {
      id: 'p1',
      type: 'POLYLINE',
      vertices: [
        { x: 0, y: 0, bulge: 0.5 },
        { x: 40, y: 0 },
        { x: 40, y: 30 },
        { x: 0, y: 30 },
      ],
      closed: true,
      layer: '0',
      color: '#a4e7c2',
      visible: true,
      locked: false,
    };
    const grips = computeColdGrips({ entities: new Map([[poly.id, poly]]), selectedIds: new Set(['p1']), activeTool: 'select' });

    const v0Move = applyGripTarget(poly, grips.find(g => g.kind === 'vertex' && g.index === 0)!, { x: -5, y: 5 });
    expect(v0Move.ok).toBe(true);
    if (v0Move.ok && v0Move.entity.type === 'POLYLINE') {
      expect(v0Move.entity.vertices[0]).toEqual({ x: -5, y: 5, bulge: 0.5 });
    }

    // Translate closing segment (index 3: V3=(0,30) -> V0=(0,0), mid=(0,15)) by dx=-10
    const seg3Move = applyGripTarget(poly, grips.find(g => g.kind === 'seg-mid' && g.index === 3)!, { x: -10, y: 15 });
    expect(seg3Move.ok).toBe(true);
    if (seg3Move.ok && seg3Move.entity.type === 'POLYLINE') {
      expect(seg3Move.entity.vertices[3]).toEqual({ x: -10, y: 30 });
      expect(seg3Move.entity.vertices[0]).toEqual({ x: -10, y: 0, bulge: 0.5 });
      expect(seg3Move.entity.vertices[1]).toEqual({ x: 40, y: 0 });
    }

    // Reject collapsing vertex onto adjacent vertex
    expect(applyGripTarget(poly, grips.find(g => g.kind === 'vertex' && g.index === 0)!, { x: 40, y: 0 }).ok).toBe(false);
    // Reject translating segment 3 right onto segment 1 (dx=+40 collapses V0 onto V1 and V3 onto V2)
    expect(applyGripTarget(poly, grips.find(g => g.kind === 'seg-mid' && g.index === 3)!, { x: 40, y: 15 }).ok).toBe(false);
  });
});
