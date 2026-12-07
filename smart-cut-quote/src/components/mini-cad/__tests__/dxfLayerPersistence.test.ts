import { readFileSync } from 'node:fs';
import DxfParser from 'dxf-parser';
import { describe, expect, it } from 'vitest';
import type { CADEntity } from '../../../lib/dxf-editor/types';
import { getLayerDocument, createLayer, editLayer, makeCurrent, applyProperties, effectiveEntity, type StyledEntity } from '../layerDocument';
import { inspectDxf, writeDxfCopy, verifyDxfCopy } from '../dxfDocument';

function drawing() {
  let map = new Map<string, CADEntity>([['one', {id:'one',type:'LINE',start:{x:1,y:2},end:{x:30,y:2},layer:'0',color:'#a4e7c2',visible:true,locked:false}]]);
  map = createLayer(map,'CUT',{color:'#ff0000',lineType:'Dashed',lineWeight:'0.50'});
  const id = [...getLayerDocument(map).layers.keys()].find(id=>id!=='0')!;
  map = applyProperties(map,['one'],{layer:id,color:'ByLayer',lineType:'ByLayer',lineWeight:'ByLayer'});
  map = makeCurrent(map,id);
  return {map,id};
}
function reopen(map:Map<string,CADEntity>) {
  const doc=getLayerDocument(map),entities=[...map.values()],content=writeDxfCopy(null,entities,doc),loaded=inspectDxf(content);
  expect(loaded.issues).toEqual([]); expect(loaded.document?.layers).toBeDefined();
  verifyDxfCopy(entities,content,doc); return {content,loaded:loaded.document!};
}

describe('qualified layer/style DXF copy persistence',()=>{
  it('round-trips named layer membership, raw ByLayer and effective styles, independently parses resources',()=>{
    const {map}=drawing(),{content,loaded}=reopen(map);
    expect(loaded.entities[0]).toMatchObject({layer:'CUT',color:'ByLayer'});
    expect(loaded.layers!.layers.get('CUT')).toMatchObject({name:'CUT',color:'#ff0000',lineType:'Dashed',lineWeight:'0.50',on:true,frozen:false,locked:false});
    expect(loaded.layers!.current).toBe('CUT');
    const parsed=new DxfParser().parseSync(content)!;
    expect(parsed.tables.layer.layers.CUT.colorIndex).toBe(1); expect(parsed.entities[0].layer).toBe('CUT');
    expect(loaded.layers!.defaults).toEqual({color:'ByLayer',lineType:'ByLayer',lineWeight:'ByLayer'});
    expect(writeDxfCopy(loaded,loaded.entities,loaded.layers)).toBe(content);
  });

  it.each(['on','frozen','locked'] as const)('persists independent layer %s state without changing entity raw visibility/lock',key=>{
    let {map,id}=drawing(); map=makeCurrent(map,'0'); map=editLayer(map,id,{[key]:key==='on'?false:true});
    const {loaded}=reopen(map),layer=loaded.layers!.layers.get('CUT')!;
    expect(layer[key]).toBe(key==='on'?false:true);expect(loaded.entities[0]).toMatchObject({visible:true,locked:false});
    expect(effectiveEntity(loaded.entities[0],loaded.layers!)[key==='locked'?'locked':'visible']).toBe(key==='locked');
  });

  it('distinguishes explicit fields from ByLayer across all three style fields',()=>{
    let {map}=drawing();map=applyProperties(map,['one'],{color:'#0000ff',lineType:'Continuous',lineWeight:'0.13'});
    const {loaded}=reopen(map);expect(loaded.entities[0]).toMatchObject({color:'#0000ff',lineType:'Continuous',lineWeight:'0.13'});
  });

  it('renames a stable layer ID and reopens its persisted name without losing membership',()=>{
    let {map,id}=drawing();map=editLayer(map,id,{name:'CUT_FINISH'});
    const {loaded}=reopen(map);expect(loaded.entities[0].layer).toBe('CUT_FINISH');expect(loaded.layers!.current).toBe('CUT_FINISH');
  });

  it('exports a legacy loaded file with layer edits, preserves original bytes and entity handles',()=>{
    const original=readFileSync('../debug_output/cad-mvp/dxf-open-20261118/fixtures-verified/01-plate-100x60-hole-r10.dxf','utf8');
    const source=inspectDxf(original).document!;let map=new Map(source.entities.map(e=>[e.id,e]));
    map=createLayer(map,'CUT',{color:'#00ff00'});const id=[...getLayerDocument(map).layers.keys()].find(k=>k!=='0')!;
    map=applyProperties(map,[source.entities[0].id],{layer:id,color:'ByLayer'});
    const content=writeDxfCopy(source,[...map.values()],getLayerDocument(map)),loaded=inspectDxf(content);
    expect(loaded.issues).toEqual([]);expect(loaded.document!.entities[0]).toMatchObject({id:source.entities[0].id,layer:'CUT',color:'ByLayer'});
    expect(source.content).toBe(original);expect(loaded.inventory.version).toBe('AC1015');
    expect(()=>verifyDxfCopy([...map.values()],content,getLayerDocument(map))).not.toThrow();
  });

  it('detects corrupted resource readback even if entity geometry and raw ByLayer are unchanged',()=>{
    const {map}=drawing(),{content}=reopen(map);
    const corrupt=content.replace('62\r\n1\r\n','62\r\n2\r\n');
    expect(()=>verifyDxfCopy([...map.values()],corrupt,getLayerDocument(map))).toThrow(/layer|style|resource/i);
  });

  it('rejects unsupported resources, missing membership and non-ASCII layer names before serialization',()=>{
    const {map,id}=drawing(),doc=getLayerDocument(map);
    expect(()=>writeDxfCopy(null,[{...map.get('one')!,layer:'missing'}],doc)).toThrow();
    const unsupported={...doc,layers:new Map(doc.layers)};unsupported.layers.set(id,{...doc.layers.get(id)!,lineType:'CustomComplex'});
    expect(()=>writeDxfCopy(null,[...map.values()],unsupported)).toThrow();
    const nonAscii={...doc,layers:new Map(doc.layers)};nonAscii.layers.set(id,{...doc.layers.get(id)!,name:'Cắt'});
    expect(()=>writeDxfCopy(null,[...map.values()],nonAscii)).toThrow(/ASCII/);
  });

  it('preserves existing ByBlock tokens without resolving them to a guessed explicit style',()=>{
    const {map}=drawing();const e={...map.get('one')!,color:'ByBlock',lineType:'ByBlock',lineWeight:'ByBlock'} as StyledEntity;
    const content=writeDxfCopy(null,[e],getLayerDocument(map)),loaded=inspectDxf(content);
    expect(loaded.issues).toEqual([]);expect(loaded.document!.entities[0]).toMatchObject({color:'ByBlock',lineType:'ByBlock',lineWeight:'ByBlock'});
    verifyDxfCopy([e],content,getLayerDocument(map));
  });
});
