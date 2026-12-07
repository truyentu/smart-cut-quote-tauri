import { describe, expect, it } from 'vitest';
import type { CADEntity, CircleEntity, LineEntity } from '../../../lib/dxf-editor/types';
import { preparePartDocument, verifyPartReadback } from '../partDocument';

const base = { layer: '0', color: '#a4e7c2', visible: true, locked: false };
export const circle = (id = 'c', x = 50, y = 50, radius = 10): CircleEntity => ({ ...base, id, type: 'CIRCLE', center: { x, y }, radius });
export const line = (id: string, ax: number, ay: number, bx: number, by: number): LineEntity => ({ ...base, id, type: 'LINE', start: { x: ax, y: ay }, end: { x: bx, y: by } });
export const rectangle = (): CADEntity[] => [line('a', 0, 0, 100, 0), line('b', 100, 0, 100, 100), line('c', 100, 100, 0, 100), line('d', 0, 100, 0, 0)];

describe('bounded scratch part document', () => {
  it('round-trips mint layer0/mm and computes analytic rectangle with circle hole', () => {
    const entities = [...rectangle(), circle('hole')];
    const result = preparePartDocument(entities);
    expect(result.parts).toHaveLength(1);
    expect(result.parts[0].area).toBeCloseTo(10000 - Math.PI * 100, 8);
    expect(result.parts[0].cutLength).toBeCloseTo(400 + Math.PI * 20, 8);
    expect(result.parts[0].pierceCount).toBe(2);
    expect(result.parts[0].polygon.holes).toHaveLength(1);
    expect(() => verifyPartReadback(entities, result.content)).not.toThrow();
    expect(result.content).toContain('AC1021');
  });
  it('returns separate parts and islands without dropping any contour', () => {
    const result = preparePartDocument([circle('outer', 0, 0, 30), circle('hole', 0, 0, 20), circle('island', 0, 0, 10), circle('separate', 100, 0, 5)]);
    expect(result.parts).toHaveLength(3);
    expect(result.parts.reduce((s, p) => s + p.pierceCount, 0)).toBe(4);
    expect(result.parts.reduce((s, p) => s + p.area, 0)).toBeCloseTo(Math.PI * (900 - 400 + 100 + 25));
  });
  it('computes tiny closed LINE areas consistently far from the drawing origin', () => {
    const x = 999999, y = 999999, d = 0.001;
    const geometry = [line('a', x, y, x + d, y), line('b', x + d, y, x + d, y + d), line('c', x + d, y + d, x, y + d), line('d', x, y + d, x, y)];
    expect(preparePartDocument(geometry).parts[0].area).toBeCloseTo(d * d, 12);
  });
  it.each([
    ['empty', []], ['open', [line('a', 0, 0, 10, 0)]],
    ['duplicate', [...rectangle(), line('dupe', 100, 0, 0, 0)]],
    ['branch', [...rectangle(), line('branch', 100, 0, 110, 10)]],
    ['self crossing', [line('a', 0, 0, 10, 10), line('b', 10, 10, 0, 10), line('c', 0, 10, 10, 0), line('d', 10, 0, 0, 0)]],
    ['crossing circles', [circle('a', 0, 0, 10), circle('b', 15, 0, 10)]],
    ['tangent circles', [circle('a', 0, 0, 10), circle('b', 20, 0, 10)]],
    ['circle tangent to line', [...rectangle(), circle('hole', 50, 10, 10)]],
    ['invalid number', [circle('c', Infinity)]],
    ['hidden', [{ ...circle(), visible: false }]], ['other layer', [{ ...circle(), layer: 'other' }]],
  ] as [string, CADEntity[]][])('rejects %s instead of repairing or dropping entities', (_name, entities) => {
    expect(() => preparePartDocument(entities)).toThrow();
  });
  it('detects changed geometry, units, appearance and entity count on readback', () => {
    const entities = [circle()]; const { content } = preparePartDocument(entities);
    expect(() => verifyPartReadback([circle('c', 51)], content)).toThrow();
    expect(() => verifyPartReadback(entities, content.replace('AC1021', 'AC1015'))).toThrow();
    expect(() => verifyPartReadback(entities, content.replace('10807234', '16777215'))).toThrow();
    expect(() => verifyPartReadback([...entities, circle('extra', 100)], content)).toThrow();
  });
});
