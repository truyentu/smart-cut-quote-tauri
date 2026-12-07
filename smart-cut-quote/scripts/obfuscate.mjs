import fs from 'node:fs';
import path from 'node:path';
import esbuild from 'esbuild';
import JavaScriptObfuscator from 'javascript-obfuscator';

const assetsDir = path.resolve('dist/assets');
if (!fs.existsSync(assetsDir)) {
  throw new Error(`Missing assets dir: ${assetsDir}`);
}

for (const file of fs.readdirSync(assetsDir)) {
  if (
    !file.endsWith('.js') ||
    file.startsWith('vendor-') ||
    file.startsWith('photoCad.worker') ||
    file.startsWith('smartCutCompute.worker') ||
    file.startsWith('stepUnfold.worker') ||
    file.startsWith('__vite-')
  ) {
    continue;
  }

  const fullPath = path.join(assetsDir, file);
  const source = fs.readFileSync(fullPath, 'utf8');
  if (source.trim().length === 0) continue;

  // Lower ONLY optional chaining (`cb?.(arg)`) while preserving all ES2022 features
  // (`import.meta.url`, async/await, BigInt) so javascript-obfuscator controlFlowFlattening
  // never strips `?.` inside comma sequences.
  const lowered = esbuild.transformSync(source, {
    loader: 'js',
    target: 'es2022',
    supported: { 'optional-chain': false },
  }).code;

  const obfuscated = JavaScriptObfuscator.obfuscate(lowered, {
    compact: true,
    controlFlowFlattening: true,
    controlFlowFlatteningThreshold: 0.4,
    deadCodeInjection: false,
    stringArray: true,
    stringArrayEncoding: ['base64'],
    stringArrayThreshold: 0.65,
    identifierNamesGenerator: 'mangled-shuffled',
    target: 'browser',
  }).getObfuscatedCode();

  fs.writeFileSync(fullPath, obfuscated);
  console.log(`Obfuscated ${file}`);
}
