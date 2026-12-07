import { expect, it } from 'vitest';
import DxfParser from 'dxf-parser';
import type { PolylineEntity } from '../../../lib/dxf-editor/types';
import { inspectDxf, writeDxfCopy, verifyDxfCopy } from '../dxfDocument';
import { translateEntity } from '../session';
import { preparePartDocument, verifyPartReadback, analyzeLoadedParts } from '../partDocument';
const path=(closed=true):PolylineEntity=>({id:'rect',type:'POLYLINE',vertices:[{x:0,y:0},{x:100,y:0},{x:100,y:60},{x:0,y:60}],closed,layer:'0',color:'#a4e7c2',visible:true,locked:false});
it.each([true,false])('exports/reopens one LWPOLYLINE closed=%s, with independent vertices/count audit',closed=>{
  const p=path(closed),content=writeDxfCopy(null,[p]);const dxf=new DxfParser().parseSync(content)!;expect(dxf.entities).toHaveLength(1);
  expect(dxf.entities[0]).toMatchObject({type:'LWPOLYLINE',shape:closed,vertices:p.vertices});
  const result=inspectDxf(content);expect(result.issues).toEqual([]);expect(result.document!.entities[0]).toMatchObject({type:'POLYLINE',closed,vertices:p.vertices});
  verifyDxfCopy([p],content);expect(()=>verifyDxfCopy([{...p,closed:!closed}],content)).toThrow();
});
it('retains raw framing on no-op and patches paired vertices during Move only',()=>{
  const content=writeDxfCopy(null,[path()]);const source=inspectDxf(content).document!;expect(writeDxfCopy(source,source.entities)).toBe(content);
  const moved=translateEntity(source.entities[0],{x:-20,y:5})!;const output=writeDxfCopy(source,[moved]);verifyDxfCopy([moved],output);
  const prefix=content.slice(0,content.indexOf('0\r\nLWPOLYLINE'));expect(output.startsWith(prefix)).toBe(true);
  expect(inspectDxf(output).document!.entities[0]).toMatchObject({vertices:[{x:-20,y:5},{x:80,y:5},{x:80,y:65},{x:-20,y:65}]});
  expect(()=>writeDxfCopy(source,[{...source.entities[0],closed:false} as PolylineEntity])).toThrow();
});
it('rejects malformed vertex framing/count/flags and unsupported polyline semantics',()=>{
  const content=writeDxfCopy(null,[path()]);
  for(const bad of [content.replace('90\r\n4','90\r\n3'),content.replace('70\r\n1\r\n10','70\r\n129\r\n10'),content.replace('20\r\n0\r\n10','20\r\n0\r\n42\r\n0.5\r\n10'),content.replace('20\r\n0\r\n10','20\r\n0\r\n40\r\n2\r\n10'),content.replace('90\r\n4','38\r\n1\r\n90\r\n4'),content.replace('20\r\n0\r\n10','10\r\n0\r\n10')])expect(inspectDxf(bad).document).toBeNull();
});
it('qualifies closed rectangle and circular hole with analytic metadata, serialized as two objects',()=>{
  const entities=[path(),{id:'hole',type:'CIRCLE' as const,layer:'0',color:'#a4e7c2',visible:true,locked:false,center:{x:50,y:30},radius:10}];
  const result=preparePartDocument(entities);verifyPartReadback(entities,result.content);
  expect(new DxfParser().parseSync(result.content)!.entities.map(e=>e.type)).toEqual(['LWPOLYLINE','CIRCLE']);
  expect(result.parts).toHaveLength(1);expect(result.parts[0].area).toBeCloseTo(6000-Math.PI*100,8);expect(result.parts[0].cutLength).toBeCloseTo(320+Math.PI*20,8);
  expect(result.parts[0].originalEntityIds).toHaveLength(2);
  const doc=inspectDxf(writeDxfCopy(null,entities)).document!;expect(analyzeLoadedParts(doc)[0].originalEntityIds).toHaveLength(2);
});
it('rejects open/self-crossing/duplicate paths for quote parts without rejecting their drawing export',()=>{
  for(const p of [path(false),{...path(),vertices:[{x:0,y:0},{x:20,y:20},{x:0,y:20},{x:20,y:0}]}]){
    expect(()=>writeDxfCopy(null,[p])).not.toThrow();expect(()=>preparePartDocument([p])).toThrow();
  }
  expect(()=>preparePartDocument([path(),{...path(),id:'duplicate'}])).toThrow();
});
