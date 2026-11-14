// Phase 0 Spike: verify ODA-converted DXF parses with dxf-parser
import DxfParser from 'dxf-parser';
import { readFileSync } from 'fs';
import { performance } from 'perf_hooks';

const files = ['khuon9.dxf', 'pressure base.dxf'];
const dir = 'E:/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/dwg_test/output';

for (const f of files) {
  console.log(`\n=== ${f} ===`);
  const content = readFileSync(`${dir}/${f}`, 'utf-8');
  console.log(`File size: ${(content.length / 1024).toFixed(1)} KB`);

  const t0 = performance.now();
  const parser = new DxfParser();
  try {
    const dxf = parser.parseSync(content);
    const t1 = performance.now();
    console.log(`Parse time: ${(t1 - t0).toFixed(1)} ms`);
    console.log(`AutoCAD version: ${dxf?.header?.$ACADVER ?? 'unknown'}`);
    const ents = dxf?.entities ?? [];
    console.log(`Entity count: ${ents.length}`);
    const types = {};
    for (const e of ents) types[e.type] = (types[e.type] || 0) + 1;
    console.log(`Entity types:`, types);
    const layers = Object.keys(dxf?.tables?.layer?.layers ?? {});
    console.log(`Layers: ${layers.length} → ${layers.slice(0, 5).join(', ')}${layers.length > 5 ? '...' : ''}`);
    const ext = dxf?.header;
    if (ext?.$EXTMIN && ext?.$EXTMAX) {
      console.log(`Bounding box: (${ext.$EXTMIN.x.toFixed(2)}, ${ext.$EXTMIN.y.toFixed(2)}) → (${ext.$EXTMAX.x.toFixed(2)}, ${ext.$EXTMAX.y.toFixed(2)})`);
    }
    console.log(`STATUS: PASS`);
  } catch (e) {
    console.log(`STATUS: FAIL - ${e.message}`);
  }
}
