import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import DxfParser from 'dxf-parser';
import { describe, expect, it } from 'vitest';
import { inspectDxf, writeDxfCopy, verifyDxfCopy } from '../dxfDocument';
import { translateEntity } from '../session';
const fixture = (name: string) => readFileSync(resolve('../debug_output/cad-mvp/dxf-open-20261118/fixtures-verified', name), 'utf8');
const plate = fixture('01-plate-100x60-hole-r10.dxf');
function admitted(content = plate) { const result = inspectDxf(content); expect(result.issues).toEqual([]); expect(result.document).toBeDefined(); return result.document!; }

describe('bounded raw DXF document, separate from quote contour qualification', () => {
  it('inventories raw records and projects exactly the admitted mm LINE/CIRCLE set', () => {
    const doc = admitted();
    expect(doc.inventory).toMatchObject({ version: 'AC1015', units: 4, counts: { LINE: 4, CIRCLE: 1 } });
    expect(doc.entities).toHaveLength(5);
    expect(doc.entities[0]).toMatchObject({ id: 'dxf:20', type: 'LINE', start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, layer: '0', color: '#ffffff' });
    expect(doc.entities[4]).toMatchObject({ type: 'CIRCLE', center: { x: 50, y: 30 }, radius: 10 });
    expect(writeDxfCopy(doc, doc.entities)).toBe(plate);
  });
  it('does not require closed contours, and admits an empty drawing', () => {
    expect(admitted(fixture('02-open-line.dxf')).entities).toHaveLength(1);
    const empty = plate.replace(/0\r\nLINE[\s\S]*?(?=0\r\nENDSEC\r\n0\r\nEOF)/, '');
    expect(admitted(empty).entities).toHaveLength(0);
  });
  it.each([
    ['03-missing-units.dxf', /INSUNITS|đơn vị/], ['04-plate-with-text.dxf', /TEXT/],
    ['05-bulged-polyline.dxf', /LWPOLYLINE/], ['06-malformed.dxf', /framing|cặp|kết thúc|EOF/],
  ])('rejects %s with a concrete reason instead of dropping data', (name, reason) => {
    const result = inspectDxf(fixture(name)); expect(result.document).toBeNull(); expect(result.issues.join(' ')).toMatch(reason);
    if (name.includes('text')) expect(result.inventory.counts).toEqual({ LINE: 4, CIRCLE: 1, TEXT: 1 });
  });
  it.each([
    [plate.replace('70\r\n0\r\n62\r\n7', '70\r\n4\r\n62\r\n7'), /khóa|layer/],
    [plate.replace('62\r\n7','62\r\n-7'), /ẩn|layer/],
    [plate.replace('30\r\n0','30\r\n1'), /XY|planar|phẳng/],
    [plate.replace('10\r\n50','10\r\nNaN'), /số|tọa độ/],
    [plate.replace('5\r\n21','5\r\n20'), /handle|trùng/],
    [plate.replace('40\r\n10','40\r\n10\r\n40\r\n10'), /trùng/],
    [plate.replace('40\r\n10','40\r\n10\r\n1001\r\nACAD'), /1001|XDATA/],
    [plate.replace('9\r\n$ACADVER','9\r\n$PRIVATE\r\n1\r\nx\r\n9\r\n$ACADVER'), /PRIVATE|header/],
    [plate.replace('0\r\nEOF', '0\r\nSECTION\r\n2\r\nOBJECTS\r\n0\r\nDICTIONARY\r\n0\r\nENDSEC\r\n0\r\nEOF'), /OBJECTS/],
  ])('rejects unsupported raw state %#', (content, reason) => {
    const result = inspectDxf(content); expect(result.document).toBeNull(); expect(result.issues.join(' ')).toMatch(reason);
  });
  it('patches Move while retaining unrelated raw records/resources/framing byte-for-byte', () => {
    const doc = admitted(); const edited = [...doc.entities]; edited[0] = translateEntity(edited[0], { x: 10, y: 20 })!;
    const output = writeDxfCopy(doc, edited); const parsed = new DxfParser().parseSync(output)!;
    expect(parsed.entities).toHaveLength(5);
    expect((parsed.entities[0] as any).vertices).toEqual([{ x: 10, y: 20, z: 0 }, { x: 110, y: 20, z: 0 }]);
    expect(output.slice(0, output.indexOf('0\r\nLINE'))).toBe(plate.slice(0, plate.indexOf('0\r\nLINE')));
    expect(output.slice(output.indexOf('0\r\nCIRCLE'))).toBe(plate.slice(plate.indexOf('0\r\nCIRCLE')));
    verifyDxfCopy(edited, output);
    expect(() => verifyDxfCopy(doc.entities, output)).toThrow();
  });
  it('exports Copy/Delete/new geometry with unique handles and a controlled HANDSEED update', () => {
    const doc = admitted(); const original = doc.entities[4]; const copy = { ...translateEntity(original, { x: 100, y: 0 })!, id: 'new-circle' };
    const edited = [...doc.entities.slice(1), copy]; const output = writeDxfCopy(doc, edited);
    const reparsed = admitted(output); expect(reparsed.entities).toHaveLength(5);
    const actual = new DxfParser().parseSync(output)!; expect(new Set(actual.entities.map(e => e.handle)).size).toBe(5);
    expect(actual.header.$HANDSEED).toBeDefined();
    expect(reparsed.entities[4]).toMatchObject({ type: 'CIRCLE', center: { x: 150, y: 30 }, radius: 10 });
    expect(output).toContain('0\r\nCIRCLE\r\n5\r\n24');
    verifyDxfCopy(edited, output);
  });
  it('creates reopenable scratch copies including open/empty documents with mint layer color', () => {
    const doc = admitted(); const entities = doc.entities.map((e: any) => ({ ...e, color: '#a4e7c2' }));
    const output = writeDxfCopy(null, entities); const reopened = admitted(output);
    const independent = new DxfParser().parseSync(output)!;
    expect((independent.entities[0] as any).vertices).toEqual([{ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }]);
    expect(reopened.layerColor).toBe('#a4e7c2'); expect(reopened.inventory.version).toBe('AC1021'); verifyDxfCopy(entities, output);
    expect(admitted(writeDxfCopy(null, [])).entities).toHaveLength(0);
  });
  it('rejects reordered sections before offsets can patch unrelated bytes', () => {
    const blocks = plate.match(/0\r\nSECTION\r\n2\r\nBLOCKS[\s\S]*?0\r\nENDSEC\r\n/)![0];
    const content = blocks + plate.replace(blocks, '');
    expect(inspectDxf(content).document).toBeNull();
  });
  it('refuses unsupported edits and corrupt readback rather than silently serializing a subset', () => {
    const doc = admitted();
    for (const changes of [{ type: 'TEXT' }, { locked: true }, { color: '#ff0000' }, { layer: 'other' }, { start: { x: Infinity, y: 0 } }]) {
      expect(() => writeDxfCopy(doc, [{ ...doc.entities[0], ...changes }])).toThrow();
    }
    expect(() => verifyDxfCopy(doc.entities, plate.replace('70\r\n4','70\r\n1'))).toThrow();
  });
});
