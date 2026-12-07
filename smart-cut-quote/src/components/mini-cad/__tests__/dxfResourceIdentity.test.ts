import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CADEntity } from '../../../lib/dxf-editor/types';
import { inspectDxf, writeDxfCopy, type DxfDocument } from '../dxfDocument';
import { bindLayerDocument, createLayer, deleteLayer, editLayer, getLayerDocument } from '../layerDocument';

function identities(content:string) {
  const lines=content.trim().split(/\r?\n/),records:{type:string;tags:[number,string][]}[]=[];
  for(let i=0;i<lines.length;i+=2){const tag:[number,string]=[Number(lines[i]),lines[i+1]];if(tag[0]===0)records.push({type:tag[1],tags:[]});records.at(-1)!.tags.push(tag);}
  const value=(r:typeof records[number],code:number)=>r.tags.find(t=>t[0]===code)?.[1];
  return {
    resources:Object.fromEntries(records.filter(r=>['LAYER','LTYPE'].includes(r.type)).map(r=>[r.type+':'+value(r,2),value(r,5)])),
    entities:records.filter(r=>['LINE','CIRCLE','ARC','LWPOLYLINE'].includes(r.type)).map(r=>value(r,5)),
    seed:parseInt(value(records[0],5)!,16),
    handles:records.filter(r=>r.type!=='SECTION').map(r=>value(r,5)).filter(Boolean).map(h=>parseInt(h!,16)),
  };
}
function load(content:string) {const result=inspectDxf(content);expect(result.issues).toEqual([]);return result.document!;}
function initial() {
  let map=new Map<string,CADEntity>([['line',{id:'line',type:'LINE',start:{x:1,y:2},end:{x:30,y:2},layer:'0',color:'#a4e7c2',visible:true,locked:false}]]);
  map=createLayer(map,'CUT',{color:'#ff0000',lineType:'Dashed',lineWeight:'0.50'});
  return load(writeDxfCopy(null,[...map.values()],getLayerDocument(map)));
}
function bound(source:DxfDocument){return bindLayerDocument(new Map(source.entities.map(e=>[e.id,e])),source.layers!);}
function moved(source:DxfDocument) {return source.entities.map(e=>e.type==='LINE'?{...e,end:{...e.end,x:e.end.x+5}}:e);}
function exportMap(source:DxfDocument,map:Map<string,CADEntity>){const content=writeDxfCopy(source,[...map.values()],getLayerDocument(map));load(content);return content;}

describe('supported DXF resource identity',()=>{
  it('retains all resource and entity handles across geometry export and repeated reopen',()=>{
    const source=initial(),before=identities(source.content),output=writeDxfCopy(source,moved(source),source.layers);
    expect(identities(output)).toEqual(before);
    const reopened=load(output),again=writeDxfCopy(reopened,moved(reopened),reopened.layers);
    expect(identities(again)).toEqual(before);
    expect(source.entities[0].type==='LINE'&&source.entities[0].end.x).toBe(30);
    expect(source.content).not.toBe(output);
  });
  it('keeps stable layer identity through rename and style edits',()=>{
    const source=initial(),before=identities(source.content);let map=bound(source);
    map=editLayer(map,'CUT',{name:'CUT_FINISH',color:'#00ff00'});
    const after=identities(exportMap(source,map));
    expect(after.resources['LAYER:CUT_FINISH']).toBe(before.resources['LAYER:CUT']);
    expect(after.resources['LAYER:0']).toBe(before.resources['LAYER:0']);
    expect(after.resources['LTYPE:DASHED']).toBe(before.resources['LTYPE:DASHED']);
    expect(after.seed).toBe(before.seed);
  });
  it('allocates a new layer and entity above a raised source HANDSEED without collisions',()=>{
    const source=load(initial().content.replace(/(9\r\n\$HANDSEED\r\n5\r\n)[^\r]+/,'$1A0'));let map=bound(source);
    map=createLayer(map,'FINISH',{color:'#00ff00'});
    map.set('new-line',{...source.entities[0],id:'new-line'});
    const before=identities(source.content),after=identities(exportMap(source,map));
    for(const [name,h] of Object.entries(before.resources))expect(after.resources[name]).toBe(h);
    expect(parseInt(after.resources['LAYER:FINISH']!,16)).toBeGreaterThanOrEqual(0xa0);
    expect(parseInt(after.entities[1]!,16)).toBeGreaterThanOrEqual(0xa0);
    expect(new Set(after.handles).size).toBe(after.handles.length);
    expect(after.handles.every(h=>h<after.seed)).toBe(true);
  });
  it('allocates a newly required linetype without renumbering existing resources',()=>{
    const source=load(writeDxfCopy(null,[initial().entities[0]]));let map=new Map(source.entities.map(e=>[e.id,e]));
    map=editLayer(map,'0',{lineType:'Dashed'});
    const before=identities(source.content),after=identities(exportMap(source,map));
    expect(after.resources['LTYPE:CONTINUOUS']).toBe(before.resources['LTYPE:CONTINUOUS']);
    expect(after.resources['LAYER:0']).toBe(before.resources['LAYER:0']);
    expect(parseInt(after.resources['LTYPE:DASHED']!,16)).toBeGreaterThanOrEqual(before.seed);
    expect(new Set(after.handles).size).toBe(after.handles.length);
  });
  it('does not reuse a deleted layer identity when its name is recreated',()=>{
    const source=initial(),old=identities(source.content).resources['LAYER:CUT'];let map=bound(source);
    map=deleteLayer(map,'CUT');map=createLayer(map,'CUT',{color:'#ff0000'});
    const after=identities(exportMap(source,map));
    expect(after.resources['LAYER:CUT']).not.toBe(old);
    expect(after.resources['LAYER:0']).toBe(identities(source.content).resources['LAYER:0']);
    expect(parseInt(after.resources['LAYER:CUT']!,16)).toBeGreaterThanOrEqual(identities(source.content).seed);
  });
  it('retains an existing supported linetype after it becomes unused',()=>{
    const source=initial();const map=editLayer(bound(source),'CUT',{lineType:'Continuous'});
    expect(identities(exportMap(source,map)).resources).toEqual(identities(source.content).resources);
  });
  it('allows allocation-free edits at the final valid HANDSEED and refuses additions',()=>{
    const source=load(initial().content.replace(/(9\r\n\$HANDSEED\r\n5\r\n)[^\r]+/,'$1FFFFFFFF'));
    const output=writeDxfCopy(source,moved(source),source.layers);
    expect(identities(output)).toEqual(identities(source.content));load(output);
    expect(()=>writeDxfCopy(source,[...source.entities,{...source.entities[0],id:'new'}],source.layers)).toThrow(/handle/i);
  });
  it('retains legacy resource handles when adding a styled layer',()=>{
    const source=load(readFileSync('../debug_output/cad-mvp/dxf-open-20261118/fixtures-verified/01-plate-100x60-hole-r10.dxf','utf8'));
    const map=createLayer(new Map(source.entities.map(e=>[e.id,e])),'NEW',{color:'#00ff00'});
    const before=identities(source.content),after=identities(exportMap(source,map));
    for(const [name,h] of Object.entries(before.resources))expect(after.resources[name]).toBe(h);
    expect(after.entities).toEqual(before.entities);
  });
  it('keeps no-op bytes unchanged',()=>{
    const source=initial();expect(writeDxfCopy(source,source.entities,source.layers)).toBe(source.content);
  });
  it('keeps a valid source HANDSEED below the scratch allocation floor on geometry-only edits',()=>{
    const lines=initial().content.trim().split('\r\n');
    for(let i=0;i<lines.length;i+=2)if(lines[i]==='5')lines[i+1]=(parseInt(lines[i+1],16)-15).toString(16).toUpperCase();
    const content=lines.join('\r\n')+'\r\n';
    const source=load(content),output=writeDxfCopy(source,moved(source),source.layers);
    expect(identities(output)).toEqual(identities(content));load(output);
  });
});
