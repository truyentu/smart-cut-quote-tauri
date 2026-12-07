import type { CADEntity } from '../../lib/dxf-editor/types';
import type { CadLayer, LayerDocument, StyledEntity } from './layerDocument';
import { rawStyle } from './layerDocument';
import type { DxfDocument } from './dxfDocument';

const palette: Record<number, string> = {1:'#ff0000',2:'#ffff00',3:'#00ff00',4:'#00ffff',5:'#0000ff',6:'#ff00ff',7:'#ffffff'};
const weights: Record<number, string> = {0:'0',13:'0.13',25:'0.25',50:'0.50',100:'1'};
const fail = (message: string): never => { throw Error('DXF layer/style: '+message); };
export function assertDxfLayerName(name: string) {
  if (!name.trim() || name !== name.trim() || name.length > 64 || /[^\x20-\x7e]/.test(name) || /[<>/\\":;?*|=]/.test(name)) fail('tên layer phải là ASCII hợp lệ (1–64 ký tự).');
}
export function readDxfColor(aci: number, rgb: number | undefined, version: string, inherit: boolean): string {
  if (!Number.isInteger(aci)) fail('ACI không hợp lệ');
  if (rgb !== undefined) {
    if (version !== 'AC1021' || !Number.isInteger(rgb) || rgb < 0 || rgb > 0xffffff || !palette[Math.abs(aci)]) fail('truecolor chưa hỗ trợ');
    return '#'+rgb.toString(16).padStart(6,'0');
  }
  if (inherit && aci === 256) return 'ByLayer'; if (inherit && aci === 0) return 'ByBlock';
  return palette[aci] ?? fail('ACI chưa hỗ trợ');
}
function colorTags(color: string, version: string, inherit: boolean): (string|number)[] {
  if (inherit && color === 'ByLayer') return [62,256]; if (inherit && color === 'ByBlock') return [62,0];
  const entry=Object.entries(palette).find(([,value])=>value===color.toLowerCase());
  if (entry) return [62,Number(entry[0])];
  if (version !== 'AC1021' || !/^#[0-9a-f]{6}$/i.test(color)) return fail('màu cần AC1021 truecolor hoặc ACI được hỗ trợ');
  return [62,7,420,parseInt(color.slice(1),16)];
}
export function readDxfLineType(name: string, inherit: boolean): string {
  return ({CONTINUOUS:'Continuous',DASHED:'Dashed',...(inherit?{BYLAYER:'ByLayer',BYBLOCK:'ByBlock'}:{})} as Record<string,string>)[name.toUpperCase()] ?? fail('linetype chưa hỗ trợ');
}
export function readDxfWeight(value: number, inherit: boolean): string {
  if (inherit && value===-1) return 'ByLayer'; if (inherit && value===-2) return 'ByBlock';
  return weights[value] ?? fail('lineweight chưa hỗ trợ');
}
function weightCode(value: string, inherit: boolean): number {
  if (inherit && value==='ByLayer') return -1; if (inherit && value==='ByBlock') return -2;
  const entry=Object.entries(weights).find(([,weight])=>weight===value); return entry?Number(entry[0]):fail('lineweight chưa hỗ trợ');
}
export function assertStyledEntity(entity: CADEntity, doc: LayerDocument, version: string) {
  if (!entity.id || !entity.visible || entity.locked || !doc.layers.has(entity.layer)) fail('entity visibility/lock/layer chưa hỗ trợ');
  const style=rawStyle(entity);colorTags(style.color,version,true);readDxfLineType(style.lineType,true);weightCode(style.lineWeight,true);
}
export function needsStyledDxf(source: DxfDocument|null, entities: CADEntity[], doc: LayerDocument) {
  const layer=doc.layers.get('0');
  return !!source?.layers || doc.revision!==0 || doc.current!=='0' || doc.layers.size!==1 || !layer || layer.name!=='0' || layer.color.toLowerCase()!==(source?.layerColor??'#a4e7c2').toLowerCase() || layer.lineType!=='Continuous' || layer.lineWeight!=='0.25' || !layer.on || layer.frozen || layer.locked || layer.external || entities.some(e=>e.layer!=='0'||e.color.toLowerCase()!==(source?.layerColor??'#a4e7c2').toLowerCase()||(e as StyledEntity).lineType!==undefined||(e as StyledEntity).lineWeight!==undefined);
}
const layerMeaning = (layer: CadLayer) => ({name:layer.name,color:layer.color.toLowerCase(),lineType:layer.lineType,lineWeight:layer.lineWeight,on:layer.on,frozen:layer.frozen,locked:layer.locked});
export function verifyDxfStyles(expected: CADEntity[], actual: CADEntity[], expectedDoc: LayerDocument, actualDoc: LayerDocument) {
  const expectedLayers=[...expectedDoc.layers.values()].map(layerMeaning).sort((a,b)=>a.name.localeCompare(b.name));
  const actualLayers=[...actualDoc.layers.values()].map(layerMeaning).sort((a,b)=>a.name.localeCompare(b.name));
  if (JSON.stringify(expectedLayers)!==JSON.stringify(actualLayers) || expectedDoc.layers.get(expectedDoc.current)?.name!==actualDoc.layers.get(actualDoc.current)?.name) fail('readback layer resources/current không khớp');
  expected.forEach((e,i)=>{
    if(expectedDoc.layers.get(e.layer)?.name!==actualDoc.layers.get(actual[i].layer)?.name || JSON.stringify(rawStyle(e))!==JSON.stringify(rawStyle(actual[i]))) fail('readback raw style/membership không khớp');
  });
}

/** Supported resources only. Future drawing defaults stay session-local; Export never marks the session clean. */
export function writeStyledDxf(source: DxfDocument|null, entities: CADEntity[], doc: LayerDocument, validate:(entity:CADEntity)=>void) {
  const version=source?.inventory.version??'AC1021', nl=source?.newline??'\r\n';
  if (!doc.layers.has('0') || !doc.layers.has(doc.current) || doc.layers.size>128) fail('layer 0/current/count không hợp lệ');
  const names=new Set<string>();
  for(const layer of doc.layers.values()) {
    assertDxfLayerName(layer.name); if(names.has(layer.name.toLowerCase()) || layer.external || layer.id==='0'&&layer.name!=='0') fail('layer trùng/xref/reserved chưa hỗ trợ');
    names.add(layer.name.toLowerCase());colorTags(layer.color,version,false);readDxfLineType(layer.lineType,false);weightCode(layer.lineWeight,false);
  }
  const ids=new Set<string>();for(const e of entities){validate(e);if(ids.has(e.id))fail('entity ID trùng');ids.add(e.id);}
  if(source?.layers && JSON.stringify(source.entities)===JSON.stringify(entities)) {
    try {verifyDxfStyles(entities,source.entities,doc,source.layers);return source.content;} catch { /* Changed resources need a new copy. */ }
  }
  let next=source?Math.max(source.maxHandle+1,source.handseed?parseInt(source.handseed.value,16):1):0x10;
  const allocate=()=>{if(next>=0xffffffff)fail('hết handle');return (next++).toString(16).toUpperCase();};
  const pairs=(values:(string|number)[])=>values.join(nl)+nl;
  const types=['Continuous',...(source?.resourceHandles?.lineTypes.has('Dashed')||[...doc.layers.values()].some(l=>l.lineType==='Dashed')||entities.some(e=>rawStyle(e).lineType==='Dashed')?['Dashed']:[])];
  let tables=pairs([0,'TABLE',2,'LTYPE',70,types.length]);
  for(const type of types) tables+=pairs([0,'LTYPE',5,source?.resourceHandles?.lineTypes.get(type)??allocate(),100,'AcDbSymbolTableRecord',100,'AcDbLinetypeTableRecord',2,type.toUpperCase(),70,0,3,type==='Continuous'?'Solid line':'Dashed',72,65,73,type==='Continuous'?0:2,40,type==='Continuous'?0:9,...(type==='Dashed'?[49,6,74,0,49,-3,74,0]:[])]);
  tables+=pairs([0,'ENDTAB',0,'TABLE',2,'LAYER',70,doc.layers.size]);
  for(const layer of doc.layers.values()) {
    const color=colorTags(layer.color,version,false); if(!layer.on)color[1]=-Number(color[1]);
    tables+=pairs([0,'LAYER',5,source?.resourceHandles?.layers.get(layer.id)??allocate(),100,'AcDbSymbolTableRecord',100,'AcDbLayerTableRecord',2,layer.name,70,(layer.frozen?1:0)|(layer.locked?4:0),...color,6,layer.lineType.toUpperCase(),370,weightCode(layer.lineWeight,false)]);
  }
  tables+=pairs([0,'ENDTAB']);
  const original=new Map(source?.records.map(record=>[record.entity.id,record])??[]);
  const chunks=entities.map(e=>{
    const record=original.get(e.id),layer=doc.layers.get(e.layer)!.name;
    if(source?.layers && record && JSON.stringify(e)===JSON.stringify(record.entity) && layer===record.entity.layer) return source.content.slice(record.start,record.end);
    const h=record?record.entity.id.slice(4):allocate(),style=rawStyle(e);
    const tags:(string|number)[]=[0,e.type==='POLYLINE'?'LWPOLYLINE':e.type,5,h,100,'AcDbEntity',8,layer,...colorTags(style.color,version,true),6,style.lineType.toUpperCase(),370,weightCode(style.lineWeight,true),100,e.type==='LINE'?'AcDbLine':e.type==='POLYLINE'?'AcDbPolyline':'AcDbCircle'];
    if(e.type==='LINE')tags.push(10,e.start.x,20,e.start.y,30,0,11,e.end.x,21,e.end.y,31,0);
    else if(e.type==='CIRCLE'||e.type==='ARC'){tags.push(10,e.center.x,20,e.center.y,30,0,40,e.radius);if(e.type==='ARC')tags.push(100,'AcDbArc',50,e.startAngle*180/Math.PI,51,e.endAngle*180/Math.PI);}
    else {tags.push(90,e.vertices.length,70,e.closed?1:0);for(const p of e.vertices)tags.push(10,p.x,20,p.y);}
    return pairs(tags);
  });
  return pairs([0,'SECTION',2,'HEADER',9,'$ACADVER',1,version,9,'$INSUNITS',70,4,9,'$HANDSEED',5,next.toString(16).toUpperCase(),9,'$CLAYER',8,doc.layers.get(doc.current)!.name,0,'ENDSEC',0,'SECTION',2,'TABLES'])+tables+pairs([0,'ENDSEC',0,'SECTION',2,'BLOCKS',0,'ENDSEC',0,'SECTION',2,'ENTITIES'])+chunks.join('')+pairs([0,'ENDSEC',0,'EOF']);
}
