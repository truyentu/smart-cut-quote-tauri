import {expect,it} from 'vitest';
import type {CADEntity,LineEntity,ArcEntity} from '../../../lib/dxf-editor/types';
import {calculateTransform,type TransformRequest} from '../transformGeometry';
import {arcSweep,arcPoint} from '../curveGeometry';

const style={layer:'CUT',color:'ByLayer',visible:true,locked:false,lineType:'Dashed',lineWeight:'0.50'};
const line:LineEntity={id:'L',type:'LINE',start:{x:12,y:20},end:{x:14,y:20},...style};
const circle:CADEntity={id:'C',type:'CIRCLE',center:{x:12,y:20},radius:2,...style};
const arc:ArcEntity={id:'A',type:'ARC',center:{x:12,y:20},radius:2,startAngle:0,endAngle:1.5*Math.PI,...style};
const poly:CADEntity={id:'P',type:'POLYLINE',vertices:[{x:12,y:20},{x:14,y:20},{x:14,y:22}],closed:true,...style};
const request=(tool:TransformRequest['tool'],value?:number):TransformRequest=>({tool,base:{x:10,y:20},value,axisEnd:{x:10,y:30}});
const point=(actual:{x:number;y:number},x:number,y:number)=>{expect(actual.x).toBeCloseTo(x,9);expect(actual.y).toBeCloseTo(y,9);};

it.each([90,-90])('rotates a mixed set %s degrees about nonzero base preserving source/style/IDs',value=>{
  const source=[line,circle,arc,poly],before=structuredClone(source),r=calculateTransform(source,request('rotate',value));
  expect(r.noOp).toBe(false);expect(source).toEqual(before);const [l,c,a,p]=r.entities as [LineEntity,typeof circle,ArcEntity,typeof poly];
  point(l.start,10,value>0?22:18);point(l.end,10,value>0?24:16);point(c.center,10,value>0?22:18);expect(c.radius).toBe(2);expect(arcSweep(a)).toBeCloseTo(1.5*Math.PI,12);
  point(arcPoint(a,a.startAngle),10,value>0?24:16);expect(p.vertices).toHaveLength(3);expect(p.closed).toBe(true);
  r.entities.forEach((e,i)=>expect(e).toMatchObject({id:source[i].id,type:source[i].type,...style}));
});
it('mirrors ARC endpoints in reverse order and keeps the native major locus',()=>{
  const r=calculateTransform([line,circle,arc,poly],request('mirror')),a=r.entities[2] as ArcEntity;
  point((r.entities[0] as LineEntity).start,8,20);point((r.entities[1] as typeof circle).center,8,20);
  point(arcPoint(a,a.startAngle),8,18);point(arcPoint(a,a.endAngle),6,20);expect(arcSweep(a)).toBeCloseTo(1.5*Math.PI,12);
  expect((r.entities[3] as typeof poly).vertices).toEqual([{x:8,y:20},{x:6,y:20},{x:6,y:22}]);expect(r.noOp).toBe(false);
});
it('arbitrary diagonal and reversed mirror axes have the same result without deduplicating',()=>{
  const p={...line,start:{x:3,y:1},end:{x:4,y:2}};
  const a=calculateTransform([p],{tool:'mirror',base:{x:0,y:0},axisEnd:{x:2,y:2}}),b=calculateTransform([p],{tool:'mirror',base:{x:2,y:2},axisEnd:{x:0,y:0}});
  point((a.entities[0] as LineEntity).start,1,3);point((b.entities[0] as LineEntity).end,2,4);
  expect(calculateTransform([{...line,start:{x:10,y:20},end:{x:10,y:30}}],request('mirror')).noOp).toBe(false);
});
it.each([2,.5])('uniform scale %s preserves type/sweep/vertex order and base-relative geometry',value=>{
  const [l,c,a,p]=calculateTransform([line,circle,arc,poly],request('scale',value)).entities as [LineEntity,typeof circle,ArcEntity,typeof poly];
  point(l.start,10+2*value,20);point(l.end,10+4*value,20);expect(c.radius).toBe(2*value);expect(a.radius).toBe(2*value);expect(a.startAngle).toBe(arc.startAngle);expect(a.endAngle).toBe(arc.endAngle);expect(p.closed).toBe(true);
});
it.each([0,360,-720,36000,360+5e-11])('rotation %s is a validated no-op',value=>{expect(calculateTransform([line],request('rotate',value)).noOp).toBe(true);});
it('scale tolerance is a no-op and boundary factors are admitted when output is valid',()=>{
  expect(calculateTransform([line],request('scale',1+5e-13)).noOp).toBe(true);
  const tiny={...circle,center:{x:0,y:0},radius:1};expect(calculateTransform([tiny],{tool:'scale',base:{x:0,y:0},value:1e-6}).entities[0]).toMatchObject({radius:1e-6});expect(calculateTransform([tiny],{tool:'scale',base:{x:0,y:0},value:1e6}).entities[0]).toMatchObject({radius:1e6});
});
it.each([0,-1,NaN,Infinity,1e-7,1e7])('rejects invalid scale %s atomically',value=>{const source=[line,circle];expect(()=>calculateTransform(source,request('scale',value))).toThrow();expect(source).toEqual([line,circle]);});
it.each([NaN,Infinity,36000.1,-36000.1])('rejects invalid rotate %s',value=>{expect(()=>calculateTransform([line],request('rotate',value))).toThrow();});
it('rejects missing/tiny axes and bounded input/output failures without partial results',()=>{
  for(const axisEnd of [undefined,{x:10,y:20},{x:10+5e-8,y:20},{x:1000001,y:0}])expect(()=>calculateTransform([line],{tool:'mirror',base:{x:10,y:20},axisEnd})).toThrow();
  expect(()=>calculateTransform([line],{tool:'scale',base:{x:NaN,y:0},value:2})).toThrow();
  expect(()=>calculateTransform([line,{...circle,center:{x:999999,y:0}}],{tool:'scale',base:{x:0,y:0},value:2})).toThrow();
  expect(()=>calculateTransform([{...circle,radius:2e-7}],request('scale',.1))).toThrow();
});
it('rejects unsupported/opaque geometry, nonfinite data and degenerate closing segments',()=>{
  const bad:any[]=[{...line,type:'TEXT'},{...line,normal:{x:0,y:0,z:-1}},{...poly,bulges:[0,1,0]},{...poly,vertices:[{x:0,y:0},{x:1,y:0},{x:0,y:0}]},{...line,end:line.start},{...arc,endAngle:arc.startAngle},{...arc,startAngle:NaN},{...circle,radius:0},{...line,start:{x:12,y:20,z:1}}];
  bad.forEach(e=>expect(()=>calculateTransform([line,e],request('rotate',90))).toThrow());
  expect(()=>calculateTransform([],request('rotate',90))).toThrow();
});
