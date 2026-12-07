import type {CADEntity} from '../../lib/dxf-editor/types';
import {getLayerDocument,effectiveEntity,rawStyle,currentEligible,layerPalette,layerTypes,layerWeights,type LayerDocument} from './layerDocument';
import {validateTransformEntity} from './transformGeometry';
export interface MatchFields {layer:boolean;color:boolean;lineType:boolean;lineWeight:boolean}
export interface GeometryDraft {start:string;end:string;center:string;radius:string}
export const allMatchFields:MatchFields={layer:true,color:true,lineType:true,lineWeight:true};
const number='[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?';
const pair=new RegExp(`^(${number})\\s*,\\s*(${number})$`,'i'),numeric=new RegExp(`^${number}$`,'i');
export const viewVisible=(e:CADEntity,doc:LayerDocument,mask:ReadonlySet<string>|null)=>effectiveEntity(e,doc).visible&&(!mask||mask.has(e.layer));
/** Validate known local geometry, preserving opaque local metadata without interpreting it. */
export function advancedSupported(e:CADEntity){
  const geometry:Record<string,string[]>={LINE:['start','end'],CIRCLE:['center','radius'],ARC:['center','radius','startAngle','endAngle'],POLYLINE:['vertices','closed']};
  const fields=geometry[e.type];if(!fields)throw Error('Object không hỗ trợ trong profile advanced.');
  for(const key of ['normal','elevation','bulge','bulges','width','startWidth','endWidth','constantWidth','thickness'])if(key in e)throw Error('Geometry 3D/bulge/width ngoài profile.');
  validateTransformEntity(Object.fromEntries(['id','type','layer','color','visible','locked',...fields].map(k=>[k,(e as any)[k]])) as unknown as CADEntity);
}
export function advancedEditable(e:CADEntity,doc:LayerDocument,mask:ReadonlySet<string>|null){
  advancedSupported(e);if(!viewVisible(e,doc,mask)||effectiveEntity(e,doc).locked)throw Error('Đích phải hiển thị, local và không khóa; từ chối cả lựa chọn.');
}
export const geometryDraft=(e:CADEntity):GeometryDraft=>({start:e.type==='LINE'?`${e.start.x},${e.start.y}`:'',end:e.type==='LINE'?`${e.end.x},${e.end.y}`:'',center:e.type==='CIRCLE'||e.type==='ARC'?`${e.center.x},${e.center.y}`:'',radius:e.type==='CIRCLE'||e.type==='ARC'?String(e.radius):''});
export function matchGeneral(map:Map<string,CADEntity>,source:string,ids:string[],fields:MatchFields,mask:ReadonlySet<string>|null):CADEntity[]{
  const doc=getLayerDocument(map),src=map.get(source),keys=(Object.keys(allMatchFields) as (keyof MatchFields)[]).filter(k=>fields[k]);
  if(!src||!ids.length||ids.includes(source)||!keys.length)throw Error('Chọn nguồn riêng, ít nhất một đích và một trường.');
  advancedSupported(src);if(!viewVisible(src,doc,mask)||doc.layers.get(src.layer)?.external)throw Error('Nguồn phải local, supported và hiển thị.');
  const raw={layer:src.layer,...rawStyle(src)},patch:Record<string,string>={};
  for(const key of keys){const value=raw[key];if(key==='layer'){const l=doc.layers.get(value);if(!l||!currentEligible(l)||mask&&!mask.has(value))throw Error('Layer đích phải local, On/thawed/unlocked và trong view mask.');}else{
    const values=key==='color'?layerPalette:key==='lineType'?layerTypes:layerWeights;
    if(value==='ByBlock'||value!=='ByLayer'&&!values.includes(value))throw Error('Style nguồn ngoài profile; ByBlock chỉ bảo toàn khi bỏ chọn trường.');
  }patch[key]=value;}
  return ids.map(id=>{const e=map.get(id);if(!e)throw Error('Đích không còn tồn tại.');advancedEditable(e,doc,mask);const current={layer:e.layer,...rawStyle(e)};return keys.some(k=>current[k]!==patch[k])?{...e,...patch}:e;});
}
function point(text:string){const m=text.trim().match(pair);if(!m)throw Error('Nhập absolute WCS x,y · mm.');const p={x:Number(m[1]),y:Number(m[2])};if(!Number.isFinite(p.x)||!Number.isFinite(p.y)||Math.abs(p.x)>1e6||Math.abs(p.y)>1e6)throw Error('Tọa độ hữu hạn trong ±1e6 mm.');return p;}
export function editGeometry(entity:CADEntity,draft:GeometryDraft):CADEntity{
  advancedSupported(entity);let result:CADEntity;
  const near=(a:number,b:number)=>Math.abs(a-b)<=1e-9;
  if(entity.type==='LINE'){
    const start=point(draft.start),end=point(draft.end);result={...entity,start,end};advancedSupported(result);
    if(near(start.x,entity.start.x)&&near(start.y,entity.start.y)&&near(end.x,entity.end.x)&&near(end.y,entity.end.y))return entity;
  }else if(entity.type==='CIRCLE'||entity.type==='ARC'){
    const center=point(draft.center),radius=numeric.test(draft.radius.trim())?Number(draft.radius):NaN;result={...entity,center,radius};advancedSupported(result);
    if(near(center.x,entity.center.x)&&near(center.y,entity.center.y)&&near(radius,entity.radius))return entity;
  }else throw Error('Geometry chỉ sửa một LINE/CIRCLE/ARC.');
  return result;
}
