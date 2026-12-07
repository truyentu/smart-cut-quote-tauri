type WorkerRequest =
  | { id: string; kind: 'dwg'; bytes: Uint8Array; targetVersion?: string; audit?: boolean }
  | { id: string; kind: 'nesting'; jsonInput: string; configJson: string };

type WorkerResponse =
  | { id: string; ok: true; result: string }
  | { id: string; ok: false; error: string };

interface SmartCutWasmExports {
  default: (input: { module_or_path: Response | string }) => Promise<unknown>;
  run_nesting_wasm: (jsonStr: string, configJson: string) => string;
  convert_dwg_to_dxf_wasm: (bytes: Uint8Array, targetVersion?: string, audit?: boolean) => string;
}

// Bump whenever public/wasm/smart_cut_wasm* is rebuilt so browsers bypass the 24h cache header
const WASM_ASSET_VERSION = '20261206-phase5-assorted-sheets';

let wasmReadyPromise: Promise<SmartCutWasmExports> | null = null;

async function ensureWasmLoaded(): Promise<SmartCutWasmExports> {
  if (!wasmReadyPromise) {
    wasmReadyPromise = (async () => {
      const glueUrl = new URL(`/wasm/smart_cut_wasm.js?v=${WASM_ASSET_VERSION}`, self.location.origin).href;
      const wasmBinUrl = new URL(`/wasm/smart_cut_wasm_bg.wasm?v=${WASM_ASSET_VERSION}`, self.location.origin).href;
      const mod = (await import(/* @vite-ignore */ glueUrl)) as SmartCutWasmExports;
      const wasmResponse = await fetch(wasmBinUrl, { credentials: 'same-origin' });
      if (!wasmResponse.ok) {
        throw new Error(`Failed to fetch SmartCut WASM (${wasmResponse.status})`);
      }
      await mod.default({ module_or_path: wasmResponse });
      return mod;
    })().catch((err) => {
      wasmReadyPromise = null;
      throw err;
    });
  }
  return wasmReadyPromise;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    const wasm = await ensureWasmLoaded();
    if (msg.kind === 'dwg') {
      const dxf = wasm.convert_dwg_to_dxf_wasm(msg.bytes, msg.targetVersion ?? 'ACAD2018', msg.audit ?? true);
      self.postMessage({ id: msg.id, ok: true, result: dxf } satisfies WorkerResponse);
      return;
    }
    if (msg.kind === 'nesting') {
      const rawJson = wasm.run_nesting_wasm(msg.jsonInput, msg.configJson);
      self.postMessage({ id: msg.id, ok: true, result: rawJson } satisfies WorkerResponse);
      return;
    }
  } catch (err) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    } satisfies WorkerResponse);
  }
};
