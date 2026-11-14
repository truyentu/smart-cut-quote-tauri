import fs from 'node:fs';
import path from 'node:path';
import JavaScriptObfuscator from 'javascript-obfuscator';

const assetsDir = path.resolve('dist/assets');
if (!fs.existsSync(assetsDir)) {
  throw new Error(`Missing assets dir: ${assetsDir}`);
}

for (const file of fs.readdirSync(assetsDir)) {
  if (!file.endsWith('.js')) continue;

  const fullPath = path.join(assetsDir, file);
  const source = fs.readFileSync(fullPath, 'utf8');
  const obfuscated = JavaScriptObfuscator.obfuscate(source, {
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
