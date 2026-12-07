/**
 * Test setup file for Vitest
 *
 * Also materializes tracked Mini-CAD DXF fixtures (`src/test/fixtures/mini-cad/`) into the
 * gitignored `../debug_output/cad-mvp/...` paths when absent on a fresh git clone (`MED-07`),
 * so existing Mini-CAD test suites pass untouched without modifying test assertions or paths.
 */
import '@testing-library/jest-dom';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function ensureTrackedMiniCadFixtures(): void {
  try {
    const setupDir = path.dirname(fileURLToPath(import.meta.url));
    const trackedRoot = path.resolve(setupDir, 'fixtures/mini-cad');
    const repoRoot = path.resolve(setupDir, '../../..');

    const verifiedSrc = path.join(trackedRoot, 'fixtures-verified');
    const verifiedDst = path.join(
      repoRoot,
      'debug_output/cad-mvp/dxf-open-20261118/fixtures-verified',
    );
    if (fs.existsSync(verifiedSrc)) {
      fs.mkdirSync(verifiedDst, { recursive: true });
      for (const entry of fs.readdirSync(verifiedSrc)) {
        const srcFile = path.join(verifiedSrc, entry);
        const target = path.join(verifiedDst, entry);
        if (!fs.existsSync(target) || !fs.readFileSync(target).equals(fs.readFileSync(srcFile))) {
          fs.copyFileSync(srcFile, target);
        }
      }
    }

    const snapSrc = path.join(trackedRoot, 'selection-snap-fixture.dxf');
    const snapDstDir = path.join(repoRoot, 'debug_output/cad-mvp/selection-live-20261121');
    const snapDst = path.join(snapDstDir, 'selection-snap-fixture.dxf');
    if (
      fs.existsSync(snapSrc) &&
      (!fs.existsSync(snapDst) || !fs.readFileSync(snapDst).equals(fs.readFileSync(snapSrc)))
    ) {
      fs.mkdirSync(snapDstDir, { recursive: true });
      fs.copyFileSync(snapSrc, snapDst);
    }
  } catch {
    // Non-fatal in browser-only environments
  }
}

ensureTrackedMiniCadFixtures();

// Polyfill localStorage when Node 25+ disables global localStorage without --localstorage-file
if (typeof window !== 'undefined' && typeof window.localStorage?.clear !== 'function') {
  const store = new Map<string, string>();
  const memoryStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    },
  };
  Object.defineProperty(window, 'localStorage', { value: memoryStorage, configurable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage, configurable: true });
}
