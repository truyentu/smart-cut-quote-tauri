import { describe, expect, it } from 'vitest';
import type { CADEntity, CircleEntity, LineEntity } from '../../../lib/dxf-editor/types';
import { calculateModify } from '../modifyGeometry';

const line = (id: string, x1: number, y1: number, x2: number, y2: number, extra = {}): LineEntity => ({ id, type:'LINE', start:{ x:x1,y:y1 }, end:{ x:x2,y:y2 }, layer:'CUT', color:'#abcdef', visible:true, locked:false, ...extra });
const target = line('T1',20,90,150,90);
const b1 = line('B1',65,65,65,115), b2 = line('B2',115,65,115,115,{ locked:true });
const circle: CircleEntity = { id:'C1',type:'CIRCLE',center:{x:95,y:35},radius:12,layer:'CUT',color:'#abcdef',visible:true,locked:false };
const endpoints = (result: CADEntity[]) => result.map(e => e.type === 'LINE' ? [e.start,e.end] : e);

describe('TRIM remove-point finite LINE profile', () => {
  it.each([
    [90, [[{x:20,y:90},{x:65,y:90}],[{x:115,y:90},{x:150,y:90}]]],
    [30, [[{x:65,y:90},{x:150,y:90}]]],
    [140, [[{x:20,y:90},{x:115,y:90}]]],
  ])('removes the interval containing x=%s and keeps every complement', (x, expected) => {
    const before = JSON.stringify([target,b1,b2]);
    const preview = calculateModify('trim',target,[target,b1,b2,line('hidden',90,70,90,110,{visible:false})],{x:x as number,y:90});
    expect(endpoints(preview.result)).toEqual(expected);
    expect(preview.removed?.type).toBe('LINE');
    expect(preview.result.every(e => e.layer === 'CUT' && e.color === '#abcdef' && e.id === target.id)).toBe(true);
    expect(JSON.stringify([target,b1,b2])).toBe(before);
  });
  it('retains source direction for reversed and oblique targets', () => {
    const reverse = calculateModify('trim',line('r',150,90,20,90),[b1,b2],{x:90,y:90});
    expect(endpoints(reverse.result)).toEqual([[{x:150,y:90},{x:115,y:90}],[{x:65,y:90},{x:20,y:90}]]);
    const diagonal = calculateModify('trim',line('d',0,0,100,100),[line('a',20,0,20,100),line('b',80,0,80,100)],{x:50,y:50});
    expect(endpoints(diagonal.result)).toEqual([[{x:0,y:0},{x:20,y:20}],[{x:80,y:80},{x:100,y:100}]]);
  });
  it('deduplicates coincident crossings without discarding narrow valid intervals', () => {
    const result = calculateModify('trim',target,[b1,{...b1,id:'duplicate'},b2],{x:90,y:90});
    expect(result.result).toHaveLength(2);
    expect(result.removed).toMatchObject({start:{x:65,y:90},end:{x:115,y:90}});
  });
  it.each([
    [[], {x:90,y:90}, /giao điểm/],
    [[line('short',65,91,65,115)], {x:90,y:90}, /giao điểm/],
    [[line('endpoint',20,70,20,110)], {x:90,y:90}, /giao điểm/],
    [[b1,b2], {x:65.4,y:90}, /gần giao điểm/],
    [[b1,b2], {x:90,y:92.1}, /trên đoạn/],
    [[line('overlap',60,90,100,90)], {x:90,y:90}, /trùng|chồng/],
    [[circle], {x:90,y:90}, /giao điểm/],
  ])('rejects unusable or ambiguous cuts (%#)', (boundaries,pick,error) => {
    expect(() => calculateModify('trim',target,boundaries as CADEntity[],pick as {x:number;y:number})).toThrow(error as RegExp);
  });
});

describe('EXTEND endpoint to first finite boundary on forward ray', () => {
  const short = line('L1',20,125,50,125);
  it.each([
    [{x:49,y:125}, [line('far',110,110,110,140),line('near',80,115,80,145)], {x:20,y:125},{x:80,y:125}],
    [{x:21,y:125}, [line('behind',0,110,0,140),line('far',-20,110,-20,140)], {x:0,y:125},{x:50,y:125}],
  ])('extends only the picked endpoint (%#)', (pick,bounds,start,end) => {
    const p = calculateModify('extend',short,bounds,pick);
    expect(p.result).toEqual([{...short,start,end}]); expect(p.removed).toBeUndefined();
  });
  it.each([
    [[line('reverse',0,110,0,140)], {x:49,y:125}, /phía/],
    [[line('finite',80,126,80,145)], {x:49,y:125}, /phía/],
    [[line('parallel',20,140,80,140)], {x:49,y:125}, /phía/],
    [[line('b',80,110,80,140)], {x:35.4,y:125}, /giữa/],
    [[line('limit',1000000,900000,1000000,999999)], {x:49,y:125}, /phía/],
  ])('rejects no forward hit or ambiguous midpoint (%#)', (bounds,pick,error) => {
    expect(() => calculateModify('extend',short,bounds as CADEntity[],pick as {x:number;y:number})).toThrow(error as RegExp);
  });
  it('handles translated large coordinates with physical tolerance', () => {
    const large = line('large',999000,999000,999900,999000);
    const p = calculateModify('extend',large,[line('bound',999950,998990,999950,999010)],{x:999899,y:999000});
    expect(p.result[0]).toMatchObject({end:{x:999950,y:999000}});
  });
});

describe('OFFSET source-preserving LINE/CIRCLE', () => {
  it.each([[105,100],[75,80]])('offsets a horizontal line toward y=%s', (pickY,resultY) => {
    const p = calculateModify('offset',target,[],{x:90,y:pickY},10);
    expect(p.result).toEqual([{...target,start:{x:20,y:resultY},end:{x:150,y:resultY}}]);
    expect(target.start).toEqual({x:20,y:90});
  });
  it('offsets vertical/reversed lines by a perpendicular physical distance', () => {
    expect(calculateModify('offset',line('v',10,100,10,0),[],{x:20,y:50},4).result[0]).toMatchObject({start:{x:14,y:100},end:{x:14,y:0}});
  });
  it.each([[{x:120,y:35},22],[{x:95,y:35},2]])('chooses circle outward/inward by radial side (%#)', (pick,radius) => {
    expect(calculateModify('offset',circle,[],pick,10).result).toEqual([{...circle,radius}]);
    expect(circle.radius).toBe(12);
  });
  it.each([0,-1,1e-7,NaN,Infinity,1000001])('rejects invalid distance %s', d => {
    expect(() => calculateModify('offset',target,[],{x:90,y:105},d)).toThrow(/Khoảng cách/);
  });
  it.each([
    [target,{x:90,y:90.5},10,/phía/],
    [circle,{x:107,y:35},10,/phía/],
    [circle,{x:95,y:35},12,/bán kính/],
    [{...circle,radius:999999},{x:-999999,y:35},2,/bán kính/],
    [line('limit',0,999999,10,999999),{x:5,y:1000000},2,/tọa độ/],
  ])('rejects ambiguous side, collapsed radius or coordinate overflow (%#)', (entity,pick,d,error) => {
    expect(() => calculateModify('offset',entity as CADEntity,[],pick as {x:number;y:number},d as number)).toThrow(error as RegExp);
  });
});

it.each([{...target,locked:true},{...target,visible:false},circle,{...target,end:target.start}])('rejects an ineligible Trim target (%#)', entity => {
  expect(() => calculateModify('trim',entity,[b1,b2],{x:90,y:90})).toThrow();
});
it('rejects nonfinite points before any computation', () => {
  expect(() => calculateModify('trim',target,[b1,b2],{x:NaN,y:90})).toThrow(/Tọa độ/);
});
