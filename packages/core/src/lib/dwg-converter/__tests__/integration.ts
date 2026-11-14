/**
 * Phase 1 integration test: exercise dwg-converter against real files.
 * Run: pnpm tsx packages/core/src/lib/dwg-converter/__tests__/integration.ts
 * or:  npx tsx ...
 */

import { convertDwgFile, isDwgConversionAvailable } from '../index';
import DxfParser from 'dxf-parser';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const FIXTURES_DIR = path.resolve(__dirname, '../../../../../../dwg_test');
const FILES = ['khuon9.DWG', 'pressure base.DWG'];

async function main() {
  console.log('Checking ODAFileConverter availability...');
  const available = await isDwgConversionAvailable();
  if (!available) {
    console.error('FAIL: ODAFileConverter not found.');
    process.exit(1);
  }
  console.log('OK.\n');

  let failed = 0;
  for (const file of FILES) {
    const dwgPath = path.join(FIXTURES_DIR, file);
    console.log(`=== ${file} ===`);
    try {
      const result = await convertDwgFile(dwgPath);
      console.log(`  adapter: ${result.adapter}`);
      console.log(`  input: ${(result.inputBytes / 1024).toFixed(1)} KB`);
      console.log(`  output: ${(result.outputBytes / 1024).toFixed(1)} KB`);
      console.log(`  elapsed: ${result.elapsedMs.toFixed(0)} ms`);

      const parser = new DxfParser();
      const dxf = parser.parseSync(result.dxf) as {
        header?: { $ACADVER?: string; $EXTMIN?: { x: number; y: number }; $EXTMAX?: { x: number; y: number } };
        entities?: { type: string }[];
      };
      const entities = dxf?.entities ?? [];
      const types: Record<string, number> = {};
      for (const e of entities) types[e.type] = (types[e.type] || 0) + 1;
      console.log(`  DXF version: ${dxf?.header?.$ACADVER ?? '?'}`);
      console.log(`  entities: ${entities.length}`, types);

      if (!entities.length) throw new Error('No entities parsed');
      console.log(`  STATUS: PASS\n`);
    } catch (e) {
      const err = e as Error;
      console.error(`  STATUS: FAIL - ${err.message}\n`);
      failed++;
    }
  }

  if (failed > 0) {
    console.error(`${failed} file(s) failed.`);
    process.exit(1);
  }
  console.log('All integration checks passed.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
