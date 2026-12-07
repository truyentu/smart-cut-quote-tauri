export interface StepUnfoldWorkerRequest {
  id: string;
  kind: 'unfold_step';
  stepBytes: Uint8Array;
  requestJson: string;
}

export type StepUnfoldWorkerResponse =
  | { id: string; ok: true; bundleJson: string }
  | { id: string; ok: false; error: string };

interface SmartCutStepWasmExports {
  default: (
    input?:
      | { module_or_path?: Response | BufferSource | WebAssembly.Module | string }
      | Response
      | BufferSource,
  ) => Promise<unknown>;
  unfold_step_bytes_wasm: (stepBytes: Uint8Array, requestJson: string) => string;
}

const IDB_DB_NAME = 'smartcut_step_wasm_cache_v1';
const IDB_STORE_NAME = 'wasm_modules';
const IDB_FALLBACK_KEY = 'smart_cut_step_wasm_v1';

let stepWasmReadyPromise: Promise<SmartCutStepWasmExports> | null = null;

function fnv1aHex(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.byteLength; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= bytes[i] ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

async function resolveGlueVersionedCacheKey(glueUrl: string): Promise<string> {
  try {
    const resp = await fetch(glueUrl, { credentials: 'same-origin' });
    if (!resp.ok) {
      return IDB_FALLBACK_KEY;
    }
    const buf = await resp.arrayBuffer();
    if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
      const digest = await crypto.subtle.digest('SHA-256', buf);
      const bytes = new Uint8Array(digest, 0, 8);
      let hex = '';
      for (let i = 0; i < bytes.length; i++) {
        hex += bytes[i].toString(16).padStart(2, '0');
      }
      return `smart_cut_step_wasm_${hex}`;
    }
    return `smart_cut_step_wasm_${fnv1aHex(new Uint8Array(buf))}`;
  } catch {
    return IDB_FALLBACK_KEY;
  }
}

function openWasmCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          db.createObjectStore(IDB_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readCachedWasmBytes(cacheKey: string): Promise<ArrayBuffer | null> {
  const db = await openWasmCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: ArrayBuffer | null) => {
      if (settled) return;
      settled = true;
      try {
        db.close();
      } catch {
        // Ignore close error
      }
      resolve(val);
    };
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const req = tx.objectStore(IDB_STORE_NAME).get(cacheKey);
      req.onsuccess = () => {
        const val = req.result;
        if (val instanceof ArrayBuffer && val.byteLength > 65536) {
          const hdr = new Uint8Array(val, 0, 4);
          if (hdr[0] === 0x00 && hdr[1] === 0x61 && hdr[2] === 0x73 && hdr[3] === 0x6d) {
            finish(val);
            return;
          }
        }
        finish(null);
      };
      req.onerror = () => finish(null);
      tx.onabort = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

async function writeCachedWasmBytes(cacheKey: string, buffer: ArrayBuffer): Promise<void> {
  const db = await openWasmCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      try {
        db.close();
      } catch {
        // Ignore close error
      }
      resolve();
    };
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      // Evict any superseded WASM binary versions before storing the current build
      store.clear();
      store.put(buffer, cacheKey);
      tx.oncomplete = () => finish();
      tx.onerror = () => finish();
      tx.onabort = () => finish();
    } catch {
      finish();
    }
  });
}

async function fetchFreshWasmBytes(
  wasmBinUrl: string,
  cacheKey: string,
  bypassHttpCache: boolean,
): Promise<ArrayBuffer> {
  const wasmResponse = await fetch(wasmBinUrl, {
    credentials: 'same-origin',
    ...(bypassHttpCache ? { cache: 'reload' as RequestCache } : {}),
  });
  if (!wasmResponse.ok) {
    throw new Error(`Failed to fetch SmartCut STEP WASM (${wasmResponse.status})`);
  }
  const wasmBytes = await wasmResponse.arrayBuffer();
  await writeCachedWasmBytes(cacheKey, wasmBytes);
  return wasmBytes;
}

async function ensureStepWasmLoaded(): Promise<SmartCutStepWasmExports> {
  if (!stepWasmReadyPromise) {
    stepWasmReadyPromise = (async () => {
      const glueUrl = new URL('/wasm/smart_cut_step_wasm.js', self.location.origin).href;
      const wasmBinUrl = new URL('/wasm/smart_cut_step_wasm.wasm', self.location.origin).href;
      const [mod, cacheKey] = await Promise.all([
        import(/* @vite-ignore */ glueUrl) as Promise<SmartCutStepWasmExports>,
        resolveGlueVersionedCacheKey(glueUrl),
      ]);

      const cachedBytes = await readCachedWasmBytes(cacheKey);
      if (cachedBytes) {
        try {
          await mod.default({ module_or_path: cachedBytes });
          return mod;
        } catch {
          // Stale or corrupted cached WASM binary: fall through to fresh network reload
        }
      }

      const freshBytes = await fetchFreshWasmBytes(wasmBinUrl, cacheKey, Boolean(cachedBytes));
      await mod.default({ module_or_path: freshBytes });
      return mod;
    })().catch((err) => {
      stepWasmReadyPromise = null;
      throw err;
    });
  }
  return stepWasmReadyPromise;
}

self.onmessage = async (event: MessageEvent<StepUnfoldWorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.kind !== 'unfold_step') {
      throw new Error(
        `Unsupported stepUnfold worker command: ${String((msg as { kind?: unknown }).kind)}`,
      );
    }
    const wasm = await ensureStepWasmLoaded();
    const bundleJson = wasm.unfold_step_bytes_wasm(msg.stepBytes, msg.requestJson);
    self.postMessage({
      id: msg.id,
      ok: true,
      bundleJson,
    } satisfies StepUnfoldWorkerResponse);
  } catch (err) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    } satisfies StepUnfoldWorkerResponse);
  }
};
