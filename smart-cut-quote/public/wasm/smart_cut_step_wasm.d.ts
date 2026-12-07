/* tslint:disable */
/* eslint-disable */

export function unfold_step_bytes_wasm(step_bytes: Uint8Array | number[], request_json: string): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __imported_wasi_snapshot_preview1_clock_time_get: (a: number, b: bigint, c: number) => number;
    readonly __imported_wasi_snapshot_preview1_environ_get: (a: number, b: number) => number;
    readonly __imported_wasi_snapshot_preview1_environ_sizes_get: (a: number, b: number) => number;
    readonly __imported_wasi_snapshot_preview1_fd_close: (a: number) => number;
    readonly __imported_wasi_snapshot_preview1_fd_fdstat_get: (a: number, b: number) => number;
    readonly __imported_wasi_snapshot_preview1_fd_prestat_dir_name: (a: number, b: number, c: number) => number;
    readonly __imported_wasi_snapshot_preview1_fd_read: (a: number, b: number, c: number, d: number) => number;
    readonly __imported_wasi_snapshot_preview1_fd_seek: (a: number, b: bigint, c: number, d: number) => number;
    readonly __imported_wasi_snapshot_preview1_fd_write: (a: number, b: number, c: number, d: number) => number;
    readonly __imported_wasi_snapshot_preview1_path_filestat_get: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly __imported_wasi_snapshot_preview1_path_open: (a: number, b: number, c: number, d: number, e: number, f: bigint, g: bigint, h: number, i: number) => number;
    readonly __imported_wasi_snapshot_preview1_proc_exit: (a: number) => void;
    readonly __imported_wasi_snapshot_preview1_random_get: (a: number, b: number) => number;
    readonly longjmp: (a: number, b: number) => void;
    readonly setjmp: (a: number) => number;
    readonly unfold_step_bytes_wasm: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly __imported_wasi_snapshot_preview1_fd_fdstat_set_flags: (a: number, b: number) => number;
    readonly __imported_wasi_snapshot_preview1_fd_prestat_get: (a: number, b: number) => number;
    readonly __wbindgen_export: WebAssembly.Table;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export2: (a: number, b: number) => number;
    readonly __wbindgen_export3: (a: number, b: number, c: number) => void;
    readonly __wbindgen_export4: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
