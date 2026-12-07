import type { CADEntity, Point2D } from '../../lib/dxf-editor/types';
import { validateStraightPath } from './pathGeometry';
import type { CadLayer, LayerDocument } from './layerDocument';
import { assertDxfLayerName, readDxfColor, readDxfLineType, readDxfWeight, assertStyledEntity, needsStyledDxf, writeStyledDxf, verifyDxfStyles } from './dxfStyles';

type Tag = { code: number; value: string; start: number; valueStart: number; valueEnd: number; end: number };
type RecordData = { tags: Tag[]; entity: CADEntity; start: number; end: number };
export type DxfInventory = { version: string; units: number | null; counts: Record<string, number> };
export interface DxfDocument {
  content: string; inventory: DxfInventory; entities: CADEntity[]; layerColor: string;
  records: RecordData[]; entityStart: number; entityEnd: number; headerEnd: number;
  handseed?: Tag; maxHandle: number; newline: string;
  layers?: LayerDocument;
  /** Validated native handles keyed by stable layer ID / canonical linetype. */
  resourceHandles?: { layers: ReadonlyMap<string,string>; lineTypes: ReadonlyMap<string,string> };
}
const LIMIT = 1e6, EPS = 1e-7;
const numberSyntax = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const fail = (message: string): never => { throw new Error(message); };
const num = (value: string) => numberSyntax.test(value) && Number.isFinite(Number(value)) ? Number(value) : fail('Giá trị số/tọa độ không hợp lệ');
const handle = (value: string) => /^[0-9a-f]{1,8}$/i.test(value) && parseInt(value, 16) > 0 ? parseInt(value, 16) : fail('handle không hợp lệ');
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 + Math.max(Math.abs(a), Math.abs(b)) * 1e-12;
function tagsOf(content: string): Tag[] {
  if (content.length > 4 * 1024 * 1024) fail('Chỉ hỗ trợ Strict ASCII DXF ≤4 MiB');
  if (/[^\x09\x0a\x0d\x20-\x7e]/.test(content)) fail('File chứa ký tự UTF-8/tiếng Việt ngoài ASCII 7-bit');
  const lines: { text: string; start: number; end: number; textEnd: number }[] = [];
  const re = /([^\r\n]*)(\r\n|\n|\r|$)/g; let match: RegExpExecArray | null;
  while ((match = re.exec(content)) && match[0].length) lines.push({ text: match[1], start: match.index, end: re.lastIndex, textEnd: match.index + match[1].length });
  if (!lines.length || lines.length % 2) fail('DXF framing: thiếu cặp group code/value');
  const tags: Tag[] = [];
  for (let i = 0; i < lines.length; i += 2) {
    if (!/^\s*\d{1,4}\s*$/.test(lines[i].text)) fail('DXF framing: group code không hợp lệ');
    const value = lines[i + 1];
    tags.push({ code: Number(lines[i].text), value: value.text.trim(), start: lines[i].start, end: value.end, valueStart: value.start, valueEnd: value.textEnd });
  }
  return tags;
}
function one(tags: Tag[], code: number, fallback?: string): string {
  const values = tags.filter(t => t.code === code);
  if (values.length > 1) fail(`Group ${code} trùng`);
  if (!values.length && fallback === undefined) fail(`Thiếu group ${code}`);
  return values[0]?.value ?? fallback!;
}
function schema(tags: Tag[], codes: number[], subclasses: string[], repeated: number[] = []) {
  for (const t of tags) if (!codes.includes(t.code)) fail(`Group ${t.code} chưa hỗ trợ (XDATA/private/resource)`);
  for (const code of new Set(tags.map(t => t.code))) if (code !== 100 && !repeated.includes(code)) one(tags, code);
  if (JSON.stringify(tags.filter(t => t.code === 100).map(t => t.value)) !== JSON.stringify(subclasses)) fail('Subclass framing chưa hỗ trợ');
}
function validPoint(p: Point2D) { return Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) <= LIMIT && Math.abs(p.y) <= LIMIT && ((p as Point2D & {z?: number}).z ?? 0) === 0; }
function validateEntity(e: CADEntity, color: string, layers?: LayerDocument, version='AC1021') {
  if (layers) assertStyledEntity(e,layers,version);
  else if (!e.id || e.layer !== '0' || e.color.toLowerCase() !== color.toLowerCase() || !e.visible || e.locked) fail('Entity style/layer/visibility chưa hỗ trợ');
  if (e.type === 'LINE') { if (!validPoint(e.start) || !validPoint(e.end) || Math.hypot(e.start.x - e.end.x, e.start.y - e.end.y) <= EPS) fail('LINE tọa độ/số hoặc độ dài không hợp lệ'); }
  else if (e.type === 'CIRCLE' || e.type === 'ARC') {
    if (!validPoint(e.center) || !Number.isFinite(e.radius) || e.radius <= EPS || e.radius > LIMIT) fail(`${e.type} tọa độ/số hoặc bán kính không hợp lệ`);
    if (e.type === 'ARC' && (![e.startAngle, e.endAngle].every(a => Number.isFinite(a) && a >= 0 && a < Math.PI * 2) || Math.abs(e.startAngle - e.endAngle) <= 1e-12)) fail('ARC góc CCW không hợp lệ');
  }
  else if (e.type === 'POLYLINE') { validateStraightPath(e); if(e.vertices.some(p=>!validPoint(p))) fail('POLYLINE phải nằm trên WCS XY'); }
  else fail('Entity chưa hỗ trợ');
}

/** Fail closed before projection. This deliberately excludes block/owner/application graphs. */
export function inspectDxf(content: string): { inventory: DxfInventory; issues: string[]; document: DxfDocument | null } {
  const inventory: DxfInventory = { version: '', units: null, counts: Object.create(null) };
  try {
    const tags = tagsOf(content), sections = new Map<string, { tags: Tag[]; start: number; end: number }>();
    let i = 0;
    while (i < tags.length && !(tags[i].code === 0 && tags[i].value === 'EOF')) {
      if (tags[i].code !== 0 || tags[i].value !== 'SECTION' || tags[i + 1]?.code !== 2) fail('DXF framing: SECTION');
      const name = tags[i + 1].value, begin = i + 2; i = begin;
      while (i < tags.length && !(tags[i].code === 0 && tags[i].value === 'ENDSEC')) {
        if (tags[i].code === 0 && ['SECTION', 'EOF'].includes(tags[i].value)) fail('DXF framing: thiếu ENDSEC'); i++;
      }
      if (i === tags.length) fail('DXF framing: không có kết thúc ENDSEC/EOF');
      if (sections.has(name)) fail(`SECTION ${name} trùng`);
      sections.set(name, { tags: tags.slice(begin, i), start: tags[begin - 1].end, end: tags[i].start }); i++;
    }
    if (i !== tags.length - 1 || tags[i]?.code !== 0 || tags[i]?.value !== 'EOF') fail('DXF framing: kết thúc EOF');
    const entitySection = sections.get('ENTITIES');
    // Inventory all raw entity records even when the load is subsequently refused.
    for (const t of entitySection?.tags ?? []) if (t.code === 0) inventory.counts[t.value] = (inventory.counts[t.value] ?? 0) + 1;
    for (const name of sections.keys()) if (!['HEADER', 'TABLES', 'BLOCKS', 'ENTITIES'].includes(name)) fail(`SECTION ${name} chưa hỗ trợ`);
    for (const name of ['HEADER', 'TABLES', 'BLOCKS', 'ENTITIES']) if (!sections.has(name)) fail(`Thiếu SECTION ${name}`);
    if ([...sections.keys()].join(',') !== 'HEADER,TABLES,BLOCKS,ENTITIES') fail('SECTION framing/order chưa hỗ trợ');
    const header = sections.get('HEADER')!, vars = new Map<string, Tag>();
    for (let j = 0; j < header.tags.length; j += 2) {
      const key = header.tags[j], value = header.tags[j + 1];
      if (key.code !== 9 || !value || !['$ACADVER', '$INSUNITS', '$HANDSEED', '$CLAYER'].includes(key.value)) fail(`header ${key.value} chưa hỗ trợ`);
      if (vars.has(key.value)) fail(`header ${key.value} trùng`); vars.set(key.value, value);
    }
    inventory.version = vars.get('$ACADVER')?.value ?? '';
    inventory.units = vars.has('$INSUNITS') ? num(vars.get('$INSUNITS')!.value) : null;
    if (!['AC1015', 'AC1021'].includes(inventory.version) || vars.get('$ACADVER')?.code !== 1) fail('Chỉ hỗ trợ AC1015/AC1021');
    if (inventory.units !== 4 || vars.get('$INSUNITS')?.code !== 70) fail('$INSUNITS phải là 4 (đơn vị mm)');
    const seed = vars.get('$HANDSEED'); if (seed && seed.code !== 5) fail('HANDSEED framing');
    const rich = vars.has('$CLAYER'); if(rich && vars.get('$CLAYER')!.code!==8) fail('CLAYER framing');
    let layers: LayerDocument | undefined;
    const loadedLayers=new Map<string,CadLayer>(),loadedTypes=new Set<string>();
    const resourceHandles={layers:new Map<string,string>(),lineTypes:new Map<string,string>()};
    const handles = new Set<number>(); let maxHandle = 0;
    function addHandle(value: string) { const h = handle(value); if (handles.has(h)) fail('handle trùng'); handles.add(h); maxHandle = Math.max(h, maxHandle); }
    const tableTags = sections.get('TABLES')!.tags; const seen = new Set<string>(); let layerColor = '#ffffff';
    for (let j = 0; j < tableTags.length;) {
      if (tableTags[j]?.code !== 0 || tableTags[j].value !== 'TABLE') fail('TABLE framing');
      const name = tableTags[j + 1]?.value;
      if (tableTags[j + 1]?.code !== 2 || !['LTYPE', 'LAYER'].includes(name) || seen.has(name)) fail(`TABLE ${name} chưa hỗ trợ/trùng`);
      seen.add(name); let end = j + 1; while (end < tableTags.length && !(tableTags[end].code === 0 && tableTags[end].value === 'ENDTAB')) end++;
      if (end === tableTags.length) fail('TABLE thiếu ENDTAB');
      const body = tableTags.slice(j + 1, end); const recordAt = body.findIndex(t => t.code === 0);
      const tableHeader = body.slice(0, recordAt); schema(tableHeader, [2, 70], []);
      const count=num(one(tableHeader,70));
      if(recordAt<0 || !Number.isInteger(count) || count<1 || count>(rich?128:1)) fail('TABLE record count chưa hỗ trợ');
      if(rich) {
        const entries:Tag[][]=[];
        for(let k=recordAt;k<body.length;) {let stop=k+1;while(stop<body.length&&body[stop].code!==0)stop++;entries.push(body.slice(k,stop));k=stop;}
        if(entries.length!==count)fail('TABLE record count không khớp');
        for(const record of entries) {
          const isLayer=name==='LAYER';
          schema(record,isLayer?[0,5,100,2,70,62,6,420,370]:[0,5,100,2,70,3,72,73,40,49,74],['AcDbSymbolTableRecord',isLayer?'AcDbLayerTableRecord':'AcDbLinetypeTableRecord'],isLayer?[]:[49,74]);
          if(one(record,0)!==name)fail('TABLE entity type không khớp');addHandle(one(record,5));
          if(isLayer) {
            const name=one(record,2),flags=num(one(record,70)),aci=num(one(record,62));assertDxfLayerName(name);
            if([...loadedLayers.keys()].some(key=>key.toLowerCase()===name.toLowerCase())||![0,1,4,5].includes(flags)||aci===0)fail('Layer trùng/xref/flags chưa hỗ trợ');
            loadedLayers.set(name,{id:name,name,color:readDxfColor(Math.abs(aci),record.some(t=>t.code===420)?num(one(record,420)):undefined,inventory.version,false),lineType:readDxfLineType(one(record,6),false),lineWeight:readDxfWeight(num(one(record,370)),false),on:aci>0,frozen:!!(flags&1),locked:!!(flags&4),external:false,reserved:['0','defpoints'].includes(name.toLowerCase())});
            resourceHandles.layers.set(name,one(record,5));
          } else {
            const type=readDxfLineType(one(record,2),false),dash=type==='Dashed';
            if(loadedTypes.has(type)||num(one(record,70))!==0||num(one(record,72))!==65||num(one(record,73))!==(dash?2:0)||num(one(record,40))!==(dash?9:0)||JSON.stringify(record.filter(t=>t.code===49).map(t=>num(t.value)))!==JSON.stringify(dash?[6,-3]:[])||JSON.stringify(record.filter(t=>t.code===74).map(t=>num(t.value)))!==JSON.stringify(dash?[0,0]:[]))fail('LTYPE pattern chưa hỗ trợ/trùng');
            loadedTypes.add(type);
            resourceHandles.lineTypes.set(type,one(record,5));
          }
        }
        j=end+1;continue;
      }
      const record = body.slice(recordAt); const isLayer = name === 'LAYER';
      schema(record, isLayer ? [0, 5, 100, 2, 70, 62, 6, 420] : [0, 5, 100, 2, 70, 3, 72, 73, 40], ['AcDbSymbolTableRecord', isLayer ? 'AcDbLayerTableRecord' : 'AcDbLinetypeTableRecord']);
      if (one(record, 0) !== name || one(record, 2) !== (isLayer ? '0' : 'CONTINUOUS') || num(one(record, 70)) !== 0) fail('layer khóa/ẩn hoặc resource chưa hỗ trợ');
      addHandle(one(record, 5));
      if (isLayer) {
        if (one(record, 6) !== 'CONTINUOUS') fail('layer linetype chưa hỗ trợ');
        const aci = num(one(record, 62));
        // Limited explicit ACI palette. Refuse other colors rather than project a guessed color.
        const palette: Record<number, string> = { 1: '#ff0000', 2: '#ffff00', 3: '#00ff00', 4: '#00ffff', 5: '#0000ff', 6: '#ff00ff', 7: '#ffffff' };
        if (!palette[aci]) fail('layer ẩn hoặc màu ACI chưa hỗ trợ'); layerColor = palette[aci];
        if (record.some(t => t.code === 420)) { const color = num(one(record, 420)); if (inventory.version !== 'AC1021' || !Number.isInteger(color) || color < 0 || color > 0xffffff) fail('layer truecolor chưa hỗ trợ'); layerColor = '#' + color.toString(16).padStart(6, '0'); }
      } else if (num(one(record, 72)) !== 65 || num(one(record, 73)) !== 0 || num(one(record, 40)) !== 0) fail('LTYPE không continuous');
      (isLayer?resourceHandles.layers:resourceHandles.lineTypes).set(isLayer?'0':'Continuous',one(record,5));
      j = end + 1;
    }
    if (seen.size !== 2) fail('Thiếu LTYPE/LAYER resources');
    if(rich) {
      const current=vars.get('$CLAYER')!.value;
      if(!loadedLayers.has('0')||!loadedLayers.has(current)||!loadedTypes.has('Continuous')||[...loadedLayers.values()].some(layer=>!loadedTypes.has(layer.lineType)))fail('Layer/current/linetype resource bị thiếu');
      layers={layers:loadedLayers,current,defaults:{color:'ByLayer',lineType:'ByLayer',lineWeight:'ByLayer'},revision:0};layerColor=loadedLayers.get('0')!.color;
    }
    if (sections.get('BLOCKS')!.tags.length) fail('BLOCKS có nội dung chưa hỗ trợ');
    const raw = entitySection!.tags, records: RecordData[] = [];
    for (let j = 0; j < raw.length;) {
      if (raw[j].code !== 0) fail('Entity framing'); let end = j + 1; while (end < raw.length && raw[end].code !== 0) end++;
      const record = raw.slice(j, end), type = record[0].value;
      if (!['LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE'].includes(type)) fail(`Entity ${type} chưa hỗ trợ (${inventory.counts[type]})`);
      const isPath = type === 'LWPOLYLINE';
      schema(record, [...(isPath ? [0, 5, 100, 8, 62, 6, 90, 70, 38, 43, 39, 10, 20, 40, 41, 42] : [0, 5, 100, 8, 62, 6, 10, 20, 30, ...(type === 'LINE' ? [11, 21, 31] : [40]), ...(type === 'ARC' ? [50, 51] : [])]),...(rich?[420,370]:[])], ['AcDbEntity', isPath ? 'AcDbPolyline' : type === 'LINE' ? 'AcDbLine' : 'AcDbCircle', ...(type === 'ARC' ? ['AcDbArc'] : [])], isPath ? [10, 20, 40, 41, 42] : []);
      const h = one(record, 5); addHandle(h);
      if (!rich && (one(record, 8) !== '0' || num(one(record, 62, '256')) !== 256 || !['BYLAYER', 'CONTINUOUS'].includes(one(record, 6, 'BYLAYER')))) fail('Entity layer/style chưa hỗ trợ');
      if (num(one(record, 30, '0')) !== 0 || num(one(record, 31, '0')) !== 0) fail('Chỉ hỗ trợ mặt phẳng WCS XY');
      const style = rich?{layer:one(record,8),color:readDxfColor(num(one(record,62,'256')),record.some(t=>t.code===420)?num(one(record,420)):undefined,inventory.version,true),lineType:readDxfLineType(one(record,6,'BYLAYER'),true),lineWeight:readDxfWeight(num(one(record,370,'-1')),true)}:{layer:'0',color:layerColor};
      if(rich && 'lineType' in style && !['ByLayer','ByBlock'].includes(style.lineType!) && !loadedTypes.has(style.lineType!))fail('Entity linetype resource bị thiếu');
      const base = { id: 'dxf:' + handle(h).toString(16).toUpperCase(), ...style, visible: true, locked: false };
      let entity: CADEntity;
      if (isPath) {
        const count = num(one(record, 90)), flag = num(one(record, 70, '0'));
        if (!Number.isInteger(count) || count < 2 || count > 1000 || ![0, 1].includes(flag)) fail('LWPOLYLINE: count/closed flags chưa hỗ trợ');
        if (record.some(t => [38, 43, 39, 40, 41, 42].includes(t.code) && num(t.value) !== 0)) fail('LWPOLYLINE: bulge/width/elevation/thickness chưa hỗ trợ');
        const first = record.findIndex(t => t.code === 10), vertices: Point2D[] = [];
        if (first < 0 || record.slice(0, first).some(t => [20, 40, 41, 42].includes(t.code))) fail('LWPOLYLINE: vertex framing');
        for (let k = first; k < record.length;) {
          if (record[k].code !== 10 || record[k + 1]?.code !== 20) fail('LWPOLYLINE: vertex XY framing');
          vertices.push({ x: num(record[k].value), y: num(record[k + 1].value) }); k += 2;
          const optional = new Set<number>();
          while (k < record.length && [40, 41, 42].includes(record[k].code)) { if (optional.has(record[k].code)) fail('LWPOLYLINE: vertex tag trùng'); optional.add(record[k++].code); }
        }
        if (vertices.length !== count) fail('LWPOLYLINE: vertex count không khớp');
        entity = { ...base, type: 'POLYLINE', vertices, closed: flag === 1 };
      } else {
        const p = { x: num(one(record, 10)), y: num(one(record, 20)) };
        entity = type === 'LINE' ? { ...base, type: 'LINE', start: p, end: { x: num(one(record, 11)), y: num(one(record, 21)) } } : type === 'ARC' ? { ...base, type: 'ARC', center: p, radius: num(one(record, 40)), startAngle: num(one(record, 50)) * Math.PI / 180, endAngle: num(one(record, 51)) * Math.PI / 180 } : { ...base, type: 'CIRCLE', center: p, radius: num(one(record, 40)) };
      }
      validateEntity(entity, layerColor, layers, inventory.version); records.push({ tags: record, entity, start: record[0].start, end: record[record.length - 1].end }); j = end;
    }
    if (seed && handle(seed.value) <= maxHandle) fail('HANDSEED phải lớn hơn mọi handle');
    return { inventory, issues: [], document: { content, inventory, entities: records.map(r => r.entity), records, layerColor, layers, resourceHandles, entityStart: entitySection!.start, entityEnd: entitySection!.end, headerEnd: header.end, handseed: seed, maxHandle, newline: content.includes('\r\n') ? '\r\n' : '\n' } };
  } catch (cause) { return { inventory, issues: [cause instanceof Error ? cause.message : String(cause)], document: null }; }
}

const pairs = (items: (string | number)[], nl: string) => items.join(nl) + nl;
function entityValues(e: CADEntity): Record<number, number> {
  if (e.type === 'LINE') return { 10: e.start.x, 20: e.start.y, 11: e.end.x, 21: e.end.y };
  if (e.type === 'CIRCLE') return { 10: e.center.x, 20: e.center.y, 40: e.radius };
  if (e.type === 'ARC') return { 10: e.center.x, 20: e.center.y, 40: e.radius, 50: e.startAngle * 180 / Math.PI, 51: e.endAngle * 180 / Math.PI };
  return fail('Entity chưa hỗ trợ');
}
function canonicalEntity(e: CADEntity, h: number, nl: string) {
  const tags: (string | number)[] = [0, e.type === 'POLYLINE' ? 'LWPOLYLINE' : e.type, 5, h.toString(16).toUpperCase(), 100, 'AcDbEntity', 8, '0', 100, e.type === 'POLYLINE' ? 'AcDbPolyline' : e.type === 'LINE' ? 'AcDbLine' : 'AcDbCircle'];
  if (e.type === 'LINE') tags.push(10, e.start.x, 20, e.start.y, 30, 0, 11, e.end.x, 21, e.end.y, 31, 0);
  else if (e.type === 'CIRCLE' || e.type === 'ARC') {
    tags.push(10, e.center.x, 20, e.center.y, 30, 0, 40, e.radius);
    if (e.type === 'ARC') tags.push(100, 'AcDbArc', 50, e.startAngle * 180 / Math.PI, 51, e.endAngle * 180 / Math.PI);
  }
  else if (e.type === 'POLYLINE') { tags.push(90, e.vertices.length, 70, e.closed ? 1 : 0); for (const p of e.vertices) tags.push(10, p.x, 20, p.y); }
  return pairs(tags, nl);
}
/** Source records/resources are retained verbatim except supported coordinates and, for additions, HANDSEED. */
export function writeDxfCopy(source: DxfDocument | null, entities: CADEntity[], layers=source?.layers): string {
  if(layers && needsStyledDxf(source,entities,layers))return writeStyledDxf(source,entities,layers,e=>validateEntity(e,source?.layerColor??'#a4e7c2',layers,source?.inventory.version??'AC1021'));
  const color = source?.layerColor ?? '#a4e7c2', ids = new Set<string>();
  for (const e of entities) { validateEntity(e, color); if (ids.has(e.id)) fail('Entity id trùng'); ids.add(e.id); }
  if (!source) {
    const nl = '\r\n';
    const prefix = pairs([0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1021', 9, '$INSUNITS', 70, 4, 9, '$HANDSEED', 5, (0x20 + entities.length).toString(16).toUpperCase(), 0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LTYPE', 70, 1, 0, 'LTYPE', 5, '10', 100, 'AcDbSymbolTableRecord', 100, 'AcDbLinetypeTableRecord', 2, 'CONTINUOUS', 70, 0, 3, 'Solid line', 72, 65, 73, 0, 40, 0, 0, 'ENDTAB', 0, 'TABLE', 2, 'LAYER', 70, 1, 0, 'LAYER', 5, '11', 100, 'AcDbSymbolTableRecord', 100, 'AcDbLayerTableRecord', 2, '0', 70, 0, 62, 7, 420, 0xa4e7c2, 6, 'CONTINUOUS', 0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES'], nl);
    return prefix + entities.map((e, i) => canonicalEntity(e, 0x20 + i, nl)).join('') + pairs([0, 'ENDSEC', 0, 'EOF'], nl);
  }
  const records = new Map(source.records.map(r => [r.entity.id, r]));
  let next = Math.max(source.maxHandle + 1, source.handseed ? handle(source.handseed.value) : 1), added = false;
  const chunks = entities.map(e => {
    const r = records.get(e.id);
    if (!r) { added = true; if (next >= 0xffffffff) fail('Hết handle'); return canonicalEntity(e, next++, source.newline); }
    if (e.type !== r.entity.type) fail('Không được đổi entity family');
    let edits: { tag: Tag; value: number }[];
    if (e.type === 'POLYLINE' && r.entity.type === 'POLYLINE') {
      if (e.closed !== r.entity.closed || e.vertices.length !== r.entity.vertices.length) fail('LWPOLYLINE: không đổi topology của raw object');
      const xyTags = r.tags.filter(t => [10, 20].includes(t.code));
      edits = xyTags.map((tag, i) => ({ tag, value: i % 2 ? e.vertices[Math.floor(i / 2)].y : e.vertices[Math.floor(i / 2)].x })).filter(({ tag, value }) => num(tag.value) !== value);
    } else {
      const values = entityValues(e);
      edits = r.tags.filter(t => values[t.code] !== undefined && num(t.value) !== values[t.code]).map(tag => ({ tag, value: values[tag.code] }));
    }
    let text = source.content.slice(r.start, r.end);
    for (const { tag: t, value } of edits.reverse()) text = text.slice(0, t.valueStart - r.start) + String(value) + text.slice(t.valueEnd - r.start);
    return text;
  });
  let prefix = source.content.slice(0, source.entityStart);
  if (added) {
    const value = next.toString(16).toUpperCase();
    if (source.handseed) prefix = prefix.slice(0, source.handseed.valueStart) + value + prefix.slice(source.handseed.valueEnd);
    else prefix = prefix.slice(0, source.headerEnd) + pairs([9, '$HANDSEED', 5, value], source.newline) + prefix.slice(source.headerEnd);
  }
  return prefix + chunks.join('') + source.content.slice(source.entityEnd);
}

export function verifyDxfCopy(expected: CADEntity[], content: string, layers?: LayerDocument): void {
  const inspected = inspectDxf(content); if (!inspected.document) fail('Readback: ' + inspected.issues.join('; '));
  const actual = inspected.document!.entities;
  if (actual.length !== expected.length) fail('Readback: sai số lượng entity');
  if(layers && inspected.document!.layers)verifyDxfStyles(expected,actual,layers,inspected.document!.layers);
  else if(inspected.document!.layers)fail('Readback: cần layer document để kiểm tra style');
  expected.forEach((e, i) => {
    const a = actual[i]; validateEntity(e, inspected.document!.layerColor,inspected.document!.layers?layers:undefined,inspected.inventory.version);
    if (e.type !== a.type || !inspected.document!.layers&&(e.layer !== a.layer || e.color.toLowerCase() !== a.color.toLowerCase())) fail('Readback: sai type/style');
    if (e.type === 'POLYLINE' && a.type === 'POLYLINE') {
      if (e.closed !== a.closed || e.vertices.length !== a.vertices.length || e.vertices.some((p, j) => !near(p.x, a.vertices[j].x) || !near(p.y, a.vertices[j].y))) fail('Readback: sai LWPOLYLINE');
      return;
    }
    const values = entityValues(e), other = entityValues(a);
    for (const code of Object.keys(values)) if (!near(values[Number(code)], other[Number(code)])) fail('Readback: sai tọa độ/bán kính');
  });
}
