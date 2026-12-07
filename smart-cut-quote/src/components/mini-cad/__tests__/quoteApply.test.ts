import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useQuoteStore } from '../../../stores/quoteStore';
import type { DxfFile } from '../../../types/quote';
import { inspectDxf } from '../dxfDocument';
import { confirmDxfSource, loadDxf, type DxfIO } from '../dxfFileSession';
import { translateEntity } from '../session';
import { captureQuoteEdit, createApplyRequest, applyDrawingToQuote } from '../quoteEditBridge';

const plate = readFileSync('../debug_output/cad-mvp/dxf-open-20261118/fixtures-verified/01-plate-100x60-hole-r10.dxf', 'utf8');
const multi = plate.replace('0\r\nENDSEC\r\n0\r\nEOF', '0\r\nCIRCLE\r\n5\r\n25\r\n100\r\nAcDbEntity\r\n8\r\n0\r\n100\r\nAcDbCircle\r\n10\r\n200\r\n20\r\n30\r\n30\r\n0\r\n40\r\n10\r\n0\r\nENDSEC\r\n0\r\nEOF');
const quote = () => useQuoteStore.getState();
const row = (id = 'target'): DxfFile => ({ id, name: id+'.dxf', path: 'source.dxf', size: plate.length, quantity: 7, operations: ['Bend'], materialGrade: 'SUS304', materialThickness: 3, machine: 'laser', priceMarkup: 15, selected: false, status: 'ok', editVersion: 2, unitFabricationCost: 123, totalFabricationCost: 861, smallHoleSurcharge: 50 });
function disk(content = plate) {
  const files = new Map([['source.dxf', content]]);
  const io: DxfIO = { read: vi.fn(async p => { if (!files.has(p)) throw Error('missing'); return files.get(p)!; }), create: vi.fn(async (_id, text) => { files.set('copy.dxf', text); return { path: 'copy.dxf', content: text }; }) };
  return { files, io };
}
async function setup(content = plate, rows = [row()]) {
  quote().addFiles(rows); const target = captureQuoteEdit(rows[0].id, '/upload');
  const d = disk(content), source = await confirmDxfSource(await loadDxf(target.sourcePath, d.io), d.io);
  const edited = source.document.entities.map(e => translateEntity(e, { x: 10, y: 20 })!);
  return { ...d, target, source, edited };
}
beforeEach(() => quote().resetQuote());
describe('existing quote Apply: exact target, source preservation and one atomic publish', () => {
  it('replaces only intended row, retains settings/id/order and refreshes exact metadata while invalidating derived data', async () => {
    const other = { ...row('other'), path: 'other.dxf' }; quote().addFiles([other]);
    const d = await setup(); const targetRow = quote().files[1];
    useQuoteStore.setState({ summary: { total: 999 } as any, nestingResult: {} as any, nestingSvgUrl: 'blob:old', batchedNestingResults: [], materialCostsByType: [{} as any], dxfAnalysisResults: new Map([['source.dxf', {} as any], ['other.dxf', {} as any]]) });
    const request = createApplyRequest(d.target, d.source, d.edited);
    let complete!: () => void; const create = d.io.create;
    d.io.create = vi.fn((...args) => new Promise(resolve => { complete = async () => resolve(await create(...args)); }));
    const pending = applyDrawingToQuote(request, d.io, () => d.edited);
    await vi.waitFor(() => expect(complete).toBeTypeOf('function'));
    expect(quote().files[1]).toBe(targetRow); complete();
    expect(await pending).toEqual(['target']);
    const updated = quote().files[1]; expect(quote().files[0]).toBe(other);
    expect(updated).toMatchObject({ id: 'target', path: 'copy.dxf', quantity: 7, operations: ['Bend'], materialGrade: 'SUS304', materialThickness: 3, machine: 'laser', priceMarkup: 15, selected: false, editVersion: 3, hasOpenContours: false });
    expect(updated.metadata?.area).toBeCloseTo(6000 - 100 * Math.PI);
    expect(updated.metadata?.cutLength).toBeCloseTo(320 + 20 * Math.PI);
    expect(updated.partPolygon?.boundingBox).toMatchObject({ minX: 10, minY: 20, maxX: 110, maxY: 80 });
    expect(updated.unitFabricationCost).toBeUndefined(); expect(updated.totalFabricationCost).toBeUndefined(); expect(updated.smallHoleSurcharge).toBeUndefined();
    expect(quote().summary).toBeNull(); expect(quote().nestingResult).toBeNull(); expect(quote().nestingSvgUrl).toBeNull(); expect(quote().batchedNestingResults).toBeNull(); expect(quote().materialCostsByType).toEqual([]);
    expect(quote().dxfAnalysisResults.has('source.dxf')).toBe(false); expect(quote().dxfAnalysisResults.has('other.dxf')).toBe(true);
    expect(d.files.get('source.dxf')).toBe(plate);
    expect(inspectDxf(d.files.get('copy.dxf')!).document?.entities[4]).toMatchObject({ center: { x: 60, y: 50 } });
    const after = quote().files; expect(await applyDrawingToQuote(request, d.io, () => d.edited)).toEqual(['target']); expect(quote().files).toBe(after); expect(d.io.create).toHaveBeenCalledTimes(1);
  });
  it('maps reordered multipart rows by complete handle membership and preserves sibling settings', async () => {
    const a = { ...row('plate'), isFromMultiPart: true, parentFileId: 'parent', originalFilePath: 'source.dxf', originalEntityIds: ['20','21','22','23','24'].map(h=>'handle-'+h), partIndex: 1 };
    const b = { ...row('disc'), quantity: 11, isFromMultiPart: true, parentFileId: 'parent', originalFilePath: 'source.dxf', originalEntityIds: ['handle-25'], partIndex: 0 };
    const d = await setup(multi, [b,a]); const edited = d.source.document.entities.map(e => e.id === 'dxf:25' ? translateEntity(e,{x:5,y:0})! : e);
    const request = createApplyRequest(d.target,d.source,edited); await applyDrawingToQuote(request,d.io);
    expect(quote().files.map(f=>f.id)).toEqual(['disc','plate']);
    expect(quote().files[0]).toMatchObject({ quantity: 11, path: 'copy.dxf', originalFilePath: 'copy.dxf', originalEntityIds: ['handle-25'] });
    expect(quote().files[0].partPolygon?.boundingBox.minX).toBeCloseTo(195);
    expect(quote().files[1].metadata?.area).toBeCloseTo(6000 - 100*Math.PI);
    expect(quote().files[1].partPolygon?.boundingBox.minX).toBe(0);
    expect(inspectDxf(d.files.get('copy.dxf')!).document?.entities).toHaveLength(6);
  });
  it('rejects unrepresented siblings, ambiguous membership and split/merge without ordinal reassignment', async () => {
    const d = await setup(multi); expect(() => createApplyRequest(d.target,d.source,d.edited)).toThrow(/part|mapping/i);
    quote().resetQuote(); const bad = { ...row(), isFromMultiPart: true, parentFileId: 'p', originalFilePath: 'source.dxf', originalEntityIds: ['handle-20'] };
    const e = await setup(multi,[bad,{...bad,id:'sibling'}]);
    expect(() => createApplyRequest(e.target,e.source,e.edited)).toThrow(/mapping|identity|part/i);
    quote().resetQuote(); const one = await setup();
    const extra = { ...one.edited[4], id: 'new', center: { x: 500, y: 0 } } as any;
    expect(() => createApplyRequest(one.target,one.source,[...one.edited,extra])).toThrow(/part|mapping/i);
  });
  it.each(['settings','draft','source','disk','corrupt','document'])('rejects %s conflict/failure without publishing or changing drawing', async mode => {
    const d=await setup(), request=createApplyRequest(d.target,d.source,d.edited); const snapshot=JSON.stringify(d.edited);
    if(mode==='settings') quote().updateFile('target',{quantity:9});
    if(mode==='draft') quote().resetQuote();
    if(mode==='source') d.files.set('source.dxf',plate+'\n');
    if(mode==='disk') d.io.create=async()=>{throw Error('disk full');};
    if(mode==='corrupt') d.io.create=async()=>({path:'copy.dxf',content:'bad'});
    const before=quote().files;
    await expect(applyDrawingToQuote(request,d.io,()=>mode==='document'?[]:d.edited)).rejects.toThrow();
    expect(quote().files).toBe(before); expect(JSON.stringify(d.edited)).toBe(snapshot);
  });
  it('rejects late setting changes and added sibling rows before atomic commit', async () => {
    const d=await setup(), request=createApplyRequest(d.target,d.source,d.edited), create=d.io.create;
    d.io.create=async(...args)=>{ const result=await create(...args); quote().updateFile('target',{operations:['Drill']}); return result; };
    await expect(applyDrawingToQuote(request,d.io)).rejects.toThrow();
    expect(quote().files[0]).toMatchObject({ path:'source.dxf',operations:['Drill'] }); expect(quote().cadReceipts.size).toBe(0);
  });
  it('advances an explicit single-file source alias to the new working copy', async () => {
    const d = await setup(plate,[{...row(),path:'source.dxf',originalFilePath:'source.dxf'}]);
    await applyDrawingToQuote(createApplyRequest(d.target,d.source,d.edited),d.io);
    expect(captureQuoteEdit('target','/upload').sourcePath).toBe('copy.dxf');
  });
  it('does not retarget an unrelated duplicate upload of the same source', async () => {
    const d=await setup(plate,[row(),row('duplicate')]);const duplicate=quote().files[1];
    await applyDrawingToQuote(createApplyRequest(d.target,d.source,d.edited),d.io);
    expect(quote().files[1]).toBe(duplicate);expect(quote().files[1].path).toBe('source.dxf');
  });
});
