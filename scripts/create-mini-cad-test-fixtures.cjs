// Independent disposable ASCII DXF fixtures; does not use the product DXF writer.
// Usage: node scripts/create-mini-cad-test-fixtures.cjs <new output directory>
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const DxfParser = require('dxf-parser');
const output = path.resolve(process.argv[2] || 'debug_output/cad-mvp/dxf-open-20261118/fixtures');
const project = path.resolve(__dirname, '..');
if (!output.startsWith(project + path.sep)) throw new Error('Output must stay inside project');
fs.mkdirSync(output, { recursive: true });
const tags = pairs => pairs.map(([code, value]) => `${code}\r\n${value}\r\n`).join('');
const header = units => [[0,'SECTION'],[2,'HEADER'],[9,'$ACADVER'],[1,'AC1015'],
  ...(units ? [[9,'$INSUNITS'],[70,4]] : []),[0,'ENDSEC']];
const tables = [[0,'SECTION'],[2,'TABLES'],[0,'TABLE'],[2,'LTYPE'],[70,1],
  [0,'LTYPE'],[5,'10'],[100,'AcDbSymbolTableRecord'],[100,'AcDbLinetypeTableRecord'],
  [2,'CONTINUOUS'],[70,0],[3,'Solid line'],[72,65],[73,0],[40,0],[0,'ENDTAB'],
  [0,'TABLE'],[2,'LAYER'],[70,1],[0,'LAYER'],[5,'11'],[100,'AcDbSymbolTableRecord'],
  [100,'AcDbLayerTableRecord'],[2,'0'],[70,0],[62,7],[6,'CONTINUOUS'],[0,'ENDTAB'],[0,'ENDSEC']];
const common = (type, handle, subclass) => [[0,type],[5,handle],[100,'AcDbEntity'],[8,'0'],[100,subclass]];
const line = (handle, x1, y1, x2, y2) => [...common('LINE',handle,'AcDbLine'),[10,x1],[20,y1],[30,0],[11,x2],[21,y2],[31,0]];
const circle = [...common('CIRCLE','24','AcDbCircle'),[10,50],[20,30],[30,0],[40,10]];
const plate = [...line('20',0,0,100,0),...line('21',100,0,100,60),...line('22',100,60,0,60),...line('23',0,60,0,0),...circle];
const document = (entities, units = true) => tags([...header(units),...tables,[0,'SECTION'],[2,'BLOCKS'],[0,'ENDSEC'],
  [0,'SECTION'],[2,'ENTITIES'],...entities,[0,'ENDSEC'],[0,'EOF']]);
const cases = [
  { name:'01-plate-100x60-hole-r10.dxf', content:document(plate), expected:{entities:5,types:{LINE:4,CIRCLE:1},units:4,width:100,height:60,area:6000-100*Math.PI,cutLength:320+20*Math.PI,pierces:2} },
  { name:'02-open-line.dxf',content:document(line('20',0,0,100,0)),expected:{entities:1,types:{LINE:1},units:4,closed:false} },
  { name:'03-missing-units.dxf',content:document(plate,false),expected:{entities:5,units:null,requiresExplicitUnitDecision:true} },
  { name:'04-plate-with-text.dxf',content:document([...plate,...common('TEXT','25','AcDbText'),[10,10],[20,70],[30,0],[40,5],[1,'MINI CAD TEST'],[7,'STANDARD']]),expected:{entities:6,types:{LINE:4,CIRCLE:1,TEXT:1},mustNotSilentlyDropText:true} },
  { name:'05-bulged-polyline.dxf',content:document([...common('LWPOLYLINE','20','AcDbPolyline'),[90,2],[70,0],[10,0],[20,0],[42,1],[10,100],[20,0]]),expected:{entities:1,types:{LWPOLYLINE:1},bulge:1,mustNotFlattenArc:true} },
  { name:'06-malformed.dxf',content:'0\r\nSECTION\r\n2\r\nENTITIES\r\n0\r\nCIRCLE\r\n10\r\n',expected:{malformed:true} },
];
const parser = new DxfParser();
const entries = cases.map(test => {
  if (!test.expected.malformed) {
    const parsed = parser.parseSync(test.content);
    assert.equal(parsed.entities.length,test.expected.entities,test.name);
    assert.equal(parsed.header.$INSUNITS ?? null,Object.hasOwn(test.expected,'units') ? test.expected.units : 4,test.name);
    if(test.expected.types) assert.deepEqual(parsed.entities.reduce((m,e)=>(m[e.type]=(m[e.type]||0)+1,m),{}),test.expected.types);
    if(test.expected.width) {
      assert.deepEqual(parsed.entities.filter(e=>e.type==='LINE').map(e=>e.vertices.map(v=>[v.x,v.y])),[[[0,0],[100,0]],[[100,0],[100,60]],[[100,60],[0,60]],[[0,60],[0,0]]]);
      const c=parsed.entities.find(e=>e.type==='CIRCLE');assert.equal(c.radius,10);assert.deepEqual([c.center.x,c.center.y],[50,30]);
    }
    if(test.expected.bulge) assert.equal(parsed.entities[0].vertices[0].bulge,1);
  } else assert.throws(() => parser.parseSync(test.content), undefined, test.name);
  const bytes=Buffer.from(test.content,'ascii');
  return {file:test.name,bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),expected:test.expected};
});
for (const test of cases) fs.writeFileSync(path.join(output,test.name),Buffer.from(test.content,'ascii'),{flag:'wx'});
const manifest={provenance:'Locally generated hand-authored test data; not exported by AutoCAD and not AutoCAD interoperability evidence.',format:'ASCII DXF AC1015; explicit mm except missing-units case; WCS XY',cases:entries};
fs.writeFileSync(path.join(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({output,fixtures:entries.length,independentParserChecks:'PASS',plate:entries[0]},null,2));
