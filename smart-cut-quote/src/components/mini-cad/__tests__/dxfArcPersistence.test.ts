import { describe, it, expect } from 'vitest';
import type { ArcEntity } from '../../../lib/dxf-editor/types';
import { inspectDxf, writeDxfCopy, verifyDxfCopy } from '../dxfDocument';
const arc: ArcEntity = { id: 'arc', type: 'ARC', layer: '0', color: '#a4e7c2', visible: true, locked: false,
  center: { x: 40, y: 50 }, radius: 12, startAngle: 1.5 * Math.PI, endAngle: Math.PI / 6 };

describe('qualified planar ARC DXF persistence', () => {
  it('writes DXF degrees and reopens a wraparound CCW arc as radians without tessellation', () => {
    const content = writeDxfCopy(null, [arc]);
    expect(content).toContain('100\r\nAcDbCircle\r\n'); expect(content).toContain('100\r\nAcDbArc\r\n50\r\n270\r\n51\r\n');
    const loaded = inspectDxf(content); expect(loaded.issues).toEqual([]);
    expect(loaded.document?.entities).toHaveLength(1);
    expect(loaded.document?.entities[0]).toMatchObject({ type: 'ARC', center: arc.center, radius: 12 });
    const actual = loaded.document!.entities[0] as ArcEntity;
    expect(actual.startAngle).toBeCloseTo(arc.startAngle, 12); expect(actual.endAngle).toBeCloseTo(arc.endAngle, 12);
    expect(() => verifyDxfCopy([arc], content)).not.toThrow();
    expect(writeDxfCopy(loaded.document, loaded.document!.entities)).toBe(content);
  });

  it('patches only supported ARC fields and retains a neighboring raw LINE record exactly', () => {
    const content = writeDxfCopy(null, [{ id: 'l', type: 'LINE', layer: '0', color: arc.color, visible: true, locked: false, start: {x: 0, y: 0}, end: {x: 2, y: 3} }, arc]);
    const source = inspectDxf(content).document!;
    const [line, loaded] = source.entities;
    const edited = { ...loaded, center: {x: -20, y: 90}, radius: 24, startAngle: Math.PI / 2, endAngle: 0 } as ArcEntity;
    const output = writeDxfCopy(source, [line, edited]); const reloaded = inspectDxf(output).document!;
    expect(output).toContain(content.slice(source.records[0].start, source.records[0].end));
    expect(reloaded.entities[1]).toMatchObject({ center: edited.center, radius: 24, startAngle: Math.PI / 2, endAngle: 0 });
    expect(() => verifyDxfCopy([line, edited], output)).not.toThrow(); expect(source.content).toBe(content);
  });

  it.each([
    { radius: 0 }, { radius: NaN }, { startAngle: NaN }, { endAngle: Infinity },
    { startAngle: 0, endAngle: 0 }, { startAngle: -1 }, { endAngle: Math.PI * 2 },
    { center: {x: 0, y: 0, z: 3} },
  ])('rejects an unrepresentable ARC before serialization: %j', patch => {
    expect(() => writeDxfCopy(null, [{...arc, ...patch}])).toThrow();
  });

  it('rejects non-default extrusion and non-planar source coordinates before projection', () => {
    const content = writeDxfCopy(null, [arc]);
    const ocs = content.replace('100\r\nAcDbArc', '210\r\n0\r\n220\r\n1\r\n230\r\n0\r\n100\r\nAcDbArc');
    expect(inspectDxf(ocs).document).toBeNull();
    expect(inspectDxf(content.replace('30\r\n0\r\n40', '30\r\n2\r\n40')).document).toBeNull();
  });
});
