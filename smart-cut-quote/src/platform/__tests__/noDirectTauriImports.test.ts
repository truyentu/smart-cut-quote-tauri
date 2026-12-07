import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(testDir, '../..');

function walkTsFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'test') continue;
      walkTsFiles(full, acc);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

describe('Single-Codebase Platform Boundary Guard', () => {
  it('forbids direct @tauri-apps/* runtime imports outside src/platform/tauri/ and legacy platform shims', () => {
    const allowedPrefix = path.resolve(srcRoot, 'platform', 'tauri');
    const legacyShims = new Set([
      path.resolve(srcRoot, 'platform', 'TauriDatabase.ts'),
      path.resolve(srcRoot, 'platform', 'TauriFileService.ts'),
    ]);

    const violations: string[] = [];
    for (const file of walkTsFiles(srcRoot)) {
      if (file.startsWith(allowedPrefix) || legacyShims.has(file)) continue;
      const content = fs.readFileSync(file, 'utf8');
      if (/from\s+['"]@tauri-apps\//.test(content) || /import\(\s*['"]@tauri-apps\//.test(content)) {
        violations.push(path.relative(srcRoot, file));
      }
    }

    expect(violations).toEqual([]);
  });
});
