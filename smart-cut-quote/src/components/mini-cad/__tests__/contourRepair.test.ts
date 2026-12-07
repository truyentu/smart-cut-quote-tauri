import { describe, expect, it } from 'vitest';
import type { CADEntity } from '../../../lib/dxf-editor/types';
import { auditContourRepair } from '../contourRepair';

const base = { layer: '0', color: '#a4e7c2', visible: true, locked: false };

describe('auditContourRepair', () => {
  it('closes a 0.35mm corner gap between two LINEs by snapping to midpoint without duplicating entities', () => {
    const entities: CADEntity[] = [
      { ...base, id: 'l1', type: 'LINE', start: { x: 0, y: 0 }, end: { x: 100, y: 0 } },
      { ...base, id: 'l2', type: 'LINE', start: { x: 100, y: 0.35 }, end: { x: 100, y: 60 } },
      { ...base, id: 'l3', type: 'LINE', start: { x: 100, y: 60 }, end: { x: 0, y: 60 } },
      { ...base, id: 'l4', type: 'LINE', start: { x: 0, y: 60 }, end: { x: 0, y: 0 } },
    ];
    const audit = auditContourRepair(entities, { tolerance: 0.5 });
    expect(audit.issues).toHaveLength(1);
    expect(audit.issues[0].kind).toBe('gap');
    expect(audit.issues[0].autoFixable).toBe(true);
    expect(audit.fixedCount).toBe(1);
    expect(audit.afterEntities).toHaveLength(4);
    expect(auditContourRepair(audit.afterEntities, { tolerance: 0.5 }).issues).toHaveLength(0);
  });

  it('closes an unclosed POLYLINE whose start/end gap is within tolerance', () => {
    const entities: CADEntity[] = [
      {
        ...base,
        id: 'p1',
        type: 'POLYLINE',
        closed: false,
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 50 },
          { x: 0, y: 50 },
          { x: 0, y: 0.2 },
        ],
      },
    ];
    const audit = auditContourRepair(entities, { tolerance: 0.5 });
    expect(audit.issues[0].kind).toBe('open-polyline');
    expect(audit.fixedCount).toBe(1);
    const fixed = audit.afterEntities[0];
    expect(fixed.type === 'POLYLINE' && fixed.closed).toBe(true);
    expect(auditContourRepair(audit.afterEntities, { tolerance: 0.5 }).issues).toHaveLength(0);
  });

  it('snaps LINE endpoint onto ARC endpoint without distorting ARC radius or center', () => {
    const arc: CADEntity = {
      ...base,
      id: 'a1',
      type: 'ARC',
      center: { x: 50, y: 0 },
      radius: 50,
      startAngle: 0,
      endAngle: Math.PI,
    };
    const line: CADEntity = {
      ...base,
      id: 'l1',
      type: 'LINE',
      start: { x: 0, y: 0 },
      end: { x: 99.8, y: 0.1 }, // ~0.224mm gap from arc start (100, 0)
    };
    const audit = auditContourRepair([arc, line], { tolerance: 0.5 });
    expect(audit.fixedCount).toBe(1);
    const outArc = audit.afterEntities.find(e => e.id === 'a1')!;
    const outLine = audit.afterEntities.find(e => e.id === 'l1')!;
    expect(outArc.type === 'ARC' && outArc.radius).toBe(50);
    expect(outLine.type === 'LINE' && outLine.end.x).toBeCloseTo(100, 6);
    expect(outLine.type === 'LINE' && outLine.end.y).toBeCloseTo(0, 6);
  });

  it('removes micro-length cutting LINE slivers', () => {
    const entities: CADEntity[] = [
      { ...base, id: 'm1', type: 'LINE', start: { x: 10, y: 10 }, end: { x: 10.0004, y: 10 } },
      { ...base, id: 'c1', type: 'CIRCLE', center: { x: 50, y: 50 }, radius: 20 },
    ];
    const audit = auditContourRepair(entities, { tolerance: 0.5 });
    expect(audit.microRemovedCount).toBe(1);
    expect(audit.afterEntities).toHaveLength(1);
    expect(audit.afterEntities[0].id).toBe('c1');
  });

  it('ignores non-cutting bend/center/annotation entities and skips locked entities', () => {
    const entities: CADEntity[] = [
      { ...base, id: 'bend1', layer: 'BEND_UP', type: 'LINE', start: { x: 0, y: 30 }, end: { x: 100, y: 30 } },
      { ...base, id: 'locked1', locked: true, type: 'LINE', start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
    ];
    const audit = auditContourRepair(entities, { tolerance: 0.5 }, e => !e.locked);
    expect(audit.issues.some(i => i.entityIds.includes('bend1'))).toBe(false);
    expect(audit.skippedLockedCount).toBe(1);
  });

  it('flags dangling endpoints larger than tolerance as manual-only issues with exact location', () => {
    const entities: CADEntity[] = [
      { ...base, id: 'l1', type: 'LINE', start: { x: 0, y: 0 }, end: { x: 100, y: 0 } },
      { ...base, id: 'l2', type: 'LINE', start: { x: 100, y: 15 }, end: { x: 100, y: 60 } },
    ];
    const audit = auditContourRepair(entities, { tolerance: 0.5 });
    expect(audit.issues.some(i => i.kind === 'dangling' && !i.autoFixable)).toBe(true);
    expect(audit.fixedCount).toBe(0);
  });
});
