import {webcrypto} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import type {CADEntity} from '../../../lib/dxf-editor/types';
import {getLayerDocument,bindLayerDocument,copyLayerMap,createLayer,editLayer,deleteLayer,makeCurrent,applyProperties,resolveStyle,effectiveEntity,layerIsDirty,assertLayerPersistence} from '../layerDocument';
vi.stubGlobal('crypto',webcrypto);
const fixture = () => new Map<string,CADEntity>([
  ['a',{id:'a',type:'LINE',start:{x:0,y:0},end:{x:100,y:0},layer:'0',color:'#ffffff',visible:true,locked:false}],
  ['b',{id:'b',type:'CIRCLE',center:{x:40,y:40},radius:10,layer:'0',color:'#ff0000',visible:true,locked:false}],
]);
const cut = (m:Map<string,CADEntity>) => [...getLayerDocument(m).layers.values()].find(l=>l.name==='CUT')!;
const withCut = () => createLayer(fixture(),' CUT ',{color:'#00ff00',lineType:'Dashed',lineWeight:'0.50'});
it('creates stable layer IDs without changing current/entity identities',()=>{
  const m=fixture(),n=createLayer(m,' CUT ',{color:'#00ff00'}),d=getLayerDocument(n);
  expect(cut(n).name).toBe('CUT'); expect(cut(n).id).not.toBe('CUT'); expect(d.current).toBe('0');
  expect(n.get('a')).toBe(m.get('a')); expect(getLayerDocument(m).layers.size).toBe(1); expect(layerIsDirty(m)).toBe(false); expect(layerIsDirty(n)).toBe(true);
  expect(getLayerDocument(copyLayerMap(n))).toBe(d);
});
it.each(['','  ','cut','a'.repeat(65),'a/b','a\\b','a:b','a;b','a?b','a*b','a|b','a=b','a<b','a>b','a"b','a\nb'])('rejects invalid or duplicate name %j atomically',name=>{
  const m=withCut(),d=getLayerDocument(m);expect(()=>createLayer(m,name,{})).toThrow();expect(getLayerDocument(m)).toBe(d);
});
it('renames layer without changing ID/membership, rejects reserved/xref edits',()=>{
  let m=withCut(); const id=cut(m).id;m=applyProperties(m,['a'],{layer:id});const a=m.get('a');
  m=editLayer(m,id,{name:'LASER'});expect(getLayerDocument(m).layers.get(id)?.name).toBe('LASER');expect(m.get('a')).toBe(a);
  expect(()=>editLayer(m,'0',{name:'OTHER'})).toThrow();expect(()=>deleteLayer(m,'0')).toThrow();
  const x=fixture(); x.set('x',{...x.get('a')!,id:'x',layer:'XREF|GRID'});expect(()=>editLayer(x,'XREF|GRID',{locked:true})).toThrow();
});
it('delete only empty/noncurrent/local/unreserved layers',()=>{
  const m=withCut(),id=cut(m).id;expect(deleteLayer(m,id).size).toBe(m.size);expect(getLayerDocument(deleteLayer(m,id)).layers.has(id)).toBe(false);
  expect(()=>deleteLayer(makeCurrent(m,id),id)).toThrow();expect(()=>deleteLayer(applyProperties(m,['a'],{layer:id}),id)).toThrow();
  const p=createLayer(m,'Defpoints',{}),pid=[...getLayerDocument(p).layers.values()].find(l=>l.name==='Defpoints')!.id;expect(()=>deleteLayer(p,pid)).toThrow();
});
it('current changes only future layer and rejects hidden/frozen/locked current',()=>{
  const m=withCut(),id=cut(m).id,n=makeCurrent(m,id);expect(n.get('a')).toBe(m.get('a'));expect(getLayerDocument(n).current).toBe(id);
  for(const patch of [{on:false},{frozen:true},{locked:true}]){expect(()=>editLayer(n,id,patch)).toThrow();expect(()=>makeCurrent(editLayer(m,id,patch),id)).toThrow();}
  expect(makeCurrent(n,id)).toBe(n);
});
it('on/frozen are independent and lock keeps inspection visibility',()=>{
  let m=withCut();const id=cut(m).id;m=applyProperties(m,['a'],{layer:id});const raw=m.get('a')!;
  m=editLayer(m,id,{on:false});m=editLayer(m,id,{frozen:true});m=editLayer(m,id,{frozen:false});
  expect(getLayerDocument(m).layers.get(id)).toMatchObject({on:false,frozen:false});expect(effectiveEntity(raw,getLayerDocument(m)).visible).toBe(false);
  m=editLayer(m,id,{on:true,locked:true});expect(effectiveEntity(raw,getLayerDocument(m))).toMatchObject({visible:true,locked:true});expect(m.get('a')).toBe(raw);
});
it('ByLayer resolves dynamically while explicit overrides remain raw',()=>{
  let m=withCut();const id=cut(m).id;m=applyProperties(m,['a'],{layer:id,color:'ByLayer',lineType:'ByLayer',lineWeight:'ByLayer'});
  expect(resolveStyle(m.get('a')!,getLayerDocument(m))).toMatchObject({color:'#00ff00',lineType:'Dashed',lineWeight:'0.50'});
  m=editLayer(m,id,{color:'#0000ff',lineType:'Continuous',lineWeight:'1'});
  expect(m.get('a')!.color).toBe('ByLayer');expect(resolveStyle(m.get('a')!,getLayerDocument(m)).color).toBe('#0000ff');expect(m.get('b')!.color).toBe('#ff0000');
});
it('ByBlock stays opaque and cannot be newly assigned',()=>{
  const m=fixture();m.set('a',{...m.get('a')!,color:'ByBlock'});const old=m.get('a')!;
  const n=applyProperties(m,['a'],{lineType:'Dashed'});expect(n.get('a')!.color).toBe('ByBlock');expect(resolveStyle(old,getLayerDocument(m)).color).toBeNull();
  expect(()=>applyProperties(m,['b'],{color:'ByBlock'})).toThrow();
});
it('whole mixed locked/unsupported set rejects without partial write',()=>{
  const m=fixture();m.set('b',{...m.get('b')!,locked:true});const a=m.get('a');expect(()=>applyProperties(m,['a','b'],{color:'#0000ff'})).toThrow();expect(m.get('a')).toBe(a);
  const p=fixture();p.set('arc',{id:'arc',type:'ARC',center:{x:0,y:0},radius:10,startAngle:0,endAngle:1,layer:'0',color:'#ffffff',visible:true,locked:false});
  expect(()=>applyProperties(p,['a','arc'],{color:'#0000ff'})).toThrow();
});
it('defaults/current differ from selected properties and reject hidden destination',()=>{
  const m=withCut(),id=cut(m).id,n=applyProperties(m,[],{layer:id,color:'ByLayer',lineType:'Dashed',lineWeight:'0.25'});
  expect(getLayerDocument(n)).toMatchObject({current:id,defaults:{color:'ByLayer',lineType:'Dashed',lineWeight:'0.25'}});expect(n.get('a')).toBe(m.get('a'));
  const p=applyProperties(m,['a','b'],{color:'ByLayer'});expect(getLayerDocument(p).current).toBe('0');expect(p.get('a')!.color).toBe('ByLayer');expect(p.get('b')!.color).toBe('ByLayer');
  expect(()=>applyProperties(editLayer(m,id,{on:false}),['a'],{layer:id})).toThrow();
});
it('no-op keeps same snapshot; changed then reverted values still dirty by history identity',()=>{
  const m=fixture();expect(editLayer(m,'0',{color:'#ffffff'})).toBe(m);expect(applyProperties(m,['a'],{color:'#ffffff'})).toBe(m);expect(layerIsDirty(m)).toBe(false);
  const n=editLayer(editLayer(m,'0',{color:'#0000ff'}),'0',{color:'#ffffff'});expect(layerIsDirty(n)).toBe(true);
});
it.each([{color:'*Mixed*'},{lineType:'BOGUS'},{lineWeight:'NaN'},{color:'ByBlock'}])('rejects invalid style %j',patch=>{
  const m=fixture();expect(()=>applyProperties(m,['a'],patch)).toThrow();
});
it('persistence refuses unsupported metadata/style instead of dropping it',()=>{
  expect(()=>assertLayerPersistence(fixture())).not.toThrow();expect(()=>assertLayerPersistence(withCut())).toThrow();
  const m=fixture();m.set('a',{...m.get('a')!,lineType:'Dashed'} as CADEntity);expect(()=>assertLayerPersistence(m)).toThrow();
});
it('preserves imported explicit color outside palette when changing independent flags or name',()=>{
  const m=fixture();m.set('a',{...m.get('a')!,color:'#123456'});
  const n=createLayer(m,'CUT',{}),id=cut(n).id;
  // Admission can contain truecolor. Unchanged preserved style is not a new assignment.
  const doc=getLayerDocument(n),layers=new Map(doc.layers);layers.set(id,{...layers.get(id)!,color:'#123456'});
  // Bind through a snapshot so imported metadata remains separate from raw entities.
  const copy=copyLayerMap(n);
  bindLayerDocument(copy,{...doc,layers});
  expect(getLayerDocument(editLayer(copy,id,{name:'LASER',color:'#123456'})).layers.get(id)?.color).toBe('#123456');
});
