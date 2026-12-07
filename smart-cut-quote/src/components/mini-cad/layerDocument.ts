import type {CADEntity} from '../../lib/dxf-editor/types';

export const layerPalette = ['#ffffff','#ff0000','#ffff00','#00ff00','#00ffff','#0000ff','#ff00ff','#a4e7c2'];
export const layerTypes = ['Continuous','Dashed','HIDDEN','CENTER','PHANTOM'], layerWeights = ['0','0.13','0.25','0.50','1'];
export interface GeneralStyle {color:string;lineType:string;lineWeight:string}
export interface CadLayer extends GeneralStyle {id:string;name:string;on:boolean;frozen:boolean;locked:boolean;external:boolean;reserved:boolean}
export interface LayerDocument {layers:ReadonlyMap<string,CadLayer>;current:string;defaults:GeneralStyle;revision:number}
export type GeneralPatch = Partial<GeneralStyle & {layer:string}>;
export type StyledEntity = CADEntity & Partial<Pick<GeneralStyle,'lineType'|'lineWeight'>>;
type EntityMap = Map<string,CADEntity>;
// Commands retain immutable Map snapshots; keep their metadata through HMR too.
const runtime: {documents: WeakMap<EntityMap,LayerDocument>; revision: number} = import.meta.hot?.data?.cadLayerRuntime ?? {
  documents: new WeakMap<EntityMap,LayerDocument>(), revision: 0,
};
if (import.meta.hot?.data) import.meta.hot.data.cadLayerRuntime = runtime;
const rawStyle = (e:StyledEntity):GeneralStyle => ({color:e.color,lineType:e.lineType??'ByLayer',lineWeight:e.lineWeight??'ByLayer'});
export {rawStyle};
export function getLayerDocument(map:EntityMap):LayerDocument {
  let doc=runtime.documents.get(map);
  if (!doc) {
    const color=[...map.values()].find(e=>e.layer==='0' && e.color.startsWith('#'))?.color??'#a4e7c2';
    const layers=new Map<string,CadLayer>();
    for(const id of new Set(['0',...[...map.values()].map(e=>e.layer)])) layers.set(id,{id,name:id,color,lineType:'Continuous',lineWeight:'0.25',on:true,frozen:false,locked:false,external:id.includes('|'),reserved:['0','defpoints'].includes(id.toLowerCase())});
    doc={layers,current:'0',defaults:{color,lineType:'ByLayer',lineWeight:'ByLayer'},revision:0};runtime.documents.set(map,doc);
  }
  return doc;
}
/** Metadata is owned by immutable Mini CAD Map snapshots, never shared core/Healing state. */
export function bindLayerDocument(map:EntityMap,doc:LayerDocument) {runtime.documents.set(map,doc);return map;}
export function copyLayerMap(map:EntityMap) {return bindLayerDocument(new Map(map),getLayerDocument(map));}
export function inheritLayerDocument(before:EntityMap,after:EntityMap) {if(!runtime.documents.has(after))bindLayerDocument(after,getLayerDocument(before));return after;}
export const layerIsDirty = (map:EntityMap) => getLayerDocument(map).revision!==0;
export const layerFingerprint = (map:EntityMap) => JSON.stringify({...getLayerDocument(map),layers:[...getLayerDocument(map).layers]});
function requireLayer(doc:LayerDocument,id:string) {const layer=doc.layers.get(id);if(!layer)throw new Error('Layer không còn tồn tại.');return layer;}
export function currentEligible(layer:CadLayer) {return layer.on && !layer.frozen && !layer.locked && !layer.external;}
function destination(doc:LayerDocument,id:string) {const layer=requireLayer(doc,id);if(!currentEligible(layer))throw new Error('Layer đích phải local, bật, thawed và không khóa.');return layer;}
function validName(doc:LayerDocument,name:string,except?:string) {
  const value=name.trim();
  if(!value || value.length>64 || /[<>/\\":;?*|=\x00-\x1f\x7f]/.test(name))throw new Error('Tên layer cần1–64 ký tự, không chứa ký tự cấm hoặc control.');
  if([...doc.layers.values()].some(l=>l.id!==except && l.name.toLowerCase()===value.toLowerCase()))throw new Error('Tên layer đã tồn tại (không phân biệt hoa thường).');
  return value;
}
function validateStyle(patch:Partial<GeneralStyle>,inherit:boolean) {
  for(const [key,values] of [['color',layerPalette],['lineType',layerTypes],['lineWeight',layerWeights]] as const) {
    const value=patch[key];
    if(value===undefined || (inherit && value==='ByLayer'))continue;
    if(key==='color' && /^#[0-9a-f]{6}$/i.test(value))continue;
    if(!values.includes(value))throw new Error('Style không hợp lệ; ByBlock chỉ đọc/bảo toàn.');
  }
}
function changed(map:EntityMap,doc:LayerDocument,entities=map) {return bindLayerDocument(new Map(entities),{...doc,revision:++runtime.revision});}
export function createLayer(map:EntityMap,name:string,style:Partial<GeneralStyle>):EntityMap {
  const doc=getLayerDocument(map),value=validName(doc,name);validateStyle(style,false);
  const id=crypto.randomUUID(),layers=new Map(doc.layers);
  layers.set(id,{id,name:value,color:'#ffffff',lineType:'Continuous',lineWeight:'0.25',...style,on:true,frozen:false,locked:false,external:false,reserved:value.toLowerCase()==='defpoints'});
  return changed(map,{...doc,layers});
}
export function editLayer(map:EntityMap,id:string,patch:Partial<Pick<CadLayer,'name'|'color'|'lineType'|'lineWeight'|'on'|'frozen'|'locked'>>):EntityMap {
  const doc=getLayerDocument(map),layer=requireLayer(doc,id);
  if(layer.external)throw new Error('Layer xref chỉ đọc.');
  if(patch.name!==undefined && layer.reserved && patch.name.trim()!==layer.name)throw new Error('Không đổi tên layer0/Defpoints.');
  const next={...layer,...patch,...(patch.name===undefined?{}:{name:validName(doc,patch.name,id)})};
  validateStyle(Object.fromEntries((['color','lineType','lineWeight'] as const).filter(k=>patch[k]!==undefined && patch[k]!==layer[k]).map(k=>[k,patch[k]])),false);
  if(id===doc.current && !currentEligible(next))throw new Error('Chuyển current layer trước khi tắt/freeze/lock.');
  if(JSON.stringify(next)===JSON.stringify(layer))return map;
  const layers=new Map(doc.layers);layers.set(id,next);return changed(map,{...doc,layers});
}
export function deleteLayer(map:EntityMap,id:string):EntityMap {
  const doc=getLayerDocument(map),layer=requireLayer(doc,id);
  if(layer.reserved || layer.external || id===doc.current || [...map.values()].some(e=>e.layer===id))throw new Error('Chỉ xóa layer trống, không current, không reserved/xref.');
  const layers=new Map(doc.layers);layers.delete(id);return changed(map,{...doc,layers});
}
export function makeCurrent(map:EntityMap,id:string):EntityMap {
  const doc=getLayerDocument(map);destination(doc,id);return id===doc.current?map:changed(map,{...doc,current:id});
}
export function resolveStyle(entity:StyledEntity,doc:LayerDocument) {
  const layer=doc.layers.get(entity.layer),raw=rawStyle(entity);
  const resolve=(key:keyof GeneralStyle) => raw[key]==='ByBlock'?null:raw[key]==='ByLayer'?layer?.[key]??null:raw[key];
  return {color:resolve('color'),lineType:resolve('lineType'),lineWeight:resolve('lineWeight'),visible:entity.visible && !!layer?.on && !layer.frozen,locked:entity.locked || !!layer?.locked || !!layer?.external};
}
export function effectiveEntity(entity:CADEntity,doc:LayerDocument):CADEntity {const style=resolveStyle(entity,doc);return {...entity,visible:style.visible,locked:style.locked};}
export const effectiveEntities = (map:EntityMap) => [...map.values()].map(e=>effectiveEntity(e,getLayerDocument(map)));
export function entityEditable(entity:CADEntity,doc:LayerDocument) {const e=effectiveEntity(entity,doc);return e.visible && !e.locked && ['LINE','CIRCLE','POLYLINE'].includes(e.type);}
export function applyProperties(map:EntityMap,ids:string[],patch:GeneralPatch):EntityMap {
  const doc=getLayerDocument(map);validateStyle(patch,true);
  if(patch.layer!==undefined)destination(doc,patch.layer);
  if(!ids.length) {
    const {layer,...style}=patch,next={...doc,current:layer??doc.current,defaults:{...doc.defaults,...style}};
    return next.current===doc.current && JSON.stringify(next.defaults)===JSON.stringify(doc.defaults)?map:changed(map,next);
  }
  const targets=ids.map(id=>map.get(id));
  if(targets.some(e=>!e || !entityEditable(e,doc)))throw new Error('Toàn bộ lựa chọn phải hỗ trợ style, hiển thị và không khóa/xref; không sửa một phần.');
  let any=false;const after=new Map(map);
  for(const entity of targets as StyledEntity[]) {
    const difference=Object.entries(patch).some(([k,v]) => (k==='layer'?entity.layer:rawStyle(entity)[k as keyof GeneralStyle])!==v);
    if(difference) {after.set(entity.id,{...entity,...patch});any=true;}
  }
  return any?changed(map,doc,after):map;
}
export function creationFields(map:EntityMap,legacyColor='#a4e7c2') {
  if(!runtime.documents.has(map) && map.size===0){const doc=getLayerDocument(map);bindLayerDocument(map,{...doc,defaults:{...doc.defaults,color:legacyColor},layers:new Map([...doc.layers].map(([id,l])=>[id,{...l,color:legacyColor}]))});}
  const doc=getLayerDocument(map);destination(doc,doc.current);
  return {layer:doc.current,color:doc.defaults.color,...(doc.defaults.lineType==='ByLayer'?{}:{lineType:doc.defaults.lineType}),...(doc.defaults.lineWeight==='ByLayer'?{}:{lineWeight:doc.defaults.lineWeight}),visible:true,locked:false};
}
export function assertLayerPersistence(map:EntityMap) {
  if(layerIsDirty(map) || [...map.values()].some(e=>{const s=e as StyledEntity;return s.lineType!==undefined || s.lineWeight!==undefined || ['ByLayer','ByBlock'].includes(e.color);}))throw new Error('Lưu layer/style chưa hỗ trợ trong DXF profile hiện tại. Undo thay đổi layer/style trước khi Export/Apply.');
}
