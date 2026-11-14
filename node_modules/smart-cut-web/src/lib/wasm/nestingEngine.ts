/**
 * WASM Nesting Engine Wrapper
 *
 * This module provides a TypeScript wrapper around the Rust WASM nesting engine.
 * It handles initialization and provides a clean API for the frontend.
 */

import { buildExteriorMap, injectHolesIntoSvg } from './svgHoleInjector';

// WASM module interface
interface WasmModule {
  greet(name: string): string;
  run_nesting_wasm(json_str: string, config_json: string): string;
}

let wasmModule: WasmModule | null = null;

/**
 * Initialize the WASM module
 * Must be called before using any nesting functions
 */
export async function initWasm(): Promise<void> {
  if (wasmModule) {
    return; // Already initialized
  }

  try {
    // Fetch the WASM JS file as text
    const response = await fetch('/wasm/smart_cut_wasm.js');
    if (!response.ok) {
      throw new Error(`Failed to fetch WASM JS: ${response.statusText}`);
    }

    const jsCode = await response.text();

    // Create a blob URL for the ES module
    const blob = new Blob([jsCode], { type: 'application/javascript' });
    const blobUrl = URL.createObjectURL(blob);

    // Import the module from the blob URL
    const wasmImport = await import(/* webpackIgnore: true */ blobUrl);

    // Clean up the blob URL
    URL.revokeObjectURL(blobUrl);

    // Initialize WASM with the .wasm file path
    await wasmImport.default('/wasm/smart_cut_wasm_bg.wasm');

    wasmModule = {
      greet: wasmImport.greet,
      run_nesting_wasm: wasmImport.run_nesting_wasm,
    };

    console.log('✅ WASM module initialized successfully');
  } catch (error) {
    console.error('❌ Failed to initialize WASM module:', error);
    throw new Error('Failed to load WASM nesting engine');
  }
}

/**
 * Nesting configuration
 */
export interface NestingConfig {
  stripWidth: number;
  stripHeight: number;
  spacing: number;
  timeLimitSecs?: number; // Default: 60s for web
  seed?: number; // For reproducible results
  useEarlyTermination?: boolean; // Default: true
  mode?: 'quick' | 'production'; // Optimization mode
  multiBin?: {
    maxSheetWidth: number;
    maxSheetHeight: number;
  };
}

/**
 * Nesting result from WASM (raw format with snake_case)
 */
interface WasmNestingResult {
  svg: string;
  utilization: number;
  strip_width: number;
  strip_height: number;
  placements: WasmPlacement[];
  computation_time_secs: number;
  multi_bin_result?: WasmMultiBinResult;
}

interface WasmPlacement {
  item_id: number;
  x: number;
  y: number;
  rotation: number;
}

interface WasmMultiBinResult {
  bins: WasmBinResult[];
  total_sheets: number;
  overall_utilization: number;
  unplaced_item_ids: number[];
}

interface WasmBinResult {
  bin_index: number;
  width_used: number;
  height: number;
  max_width: number;
  placed_items: WasmBinPlacement[];
  utilization: number;
}

interface WasmBinPlacement {
  item_id: number;
  x: number;
  y: number;
  rotation: number;
  original_strip_x: number;
}

/**
 * Nesting result (camelCase for frontend)
 */
export interface NestingResult {
  svg: string;
  utilization: number;
  stripWidth: number;
  stripHeight: number;
  placements: Placement[];
  computationTimeSecs: number;
  multiBinResult?: MultiBinResult;
}

export interface Placement {
  itemId: number;
  x: number;
  y: number;
  rotation: number;
}

export interface MultiBinResult {
  bins: BinResult[];
  totalSheets: number;
  overallUtilization: number;
  unplacedItemIds: number[];
}

export interface BinResult {
  binIndex: number;
  widthUsed: number;
  height: number;
  maxWidth: number;
  placedItems: BinPlacement[];
  utilization: number;
}

export interface BinPlacement {
  itemId: number;
  x: number;
  y: number;
  rotation: number;
  originalStripX: number;
}

/**
 * DXF file data for nesting
 */
export interface DxfFileData {
  id: string;
  name: string;
  content: string; // DXF file content
  quantity: number;
  /** Pre-extracted polygon from multi-part split — bypasses DXF re-parsing */
  partPolygon?: {
    exterior: [number, number][];
    holes: [number, number][][];
  };
}

/**
 * Run nesting optimization using WASM
 *
 * @param files - Array of DXF files with content
 * @param config - Nesting configuration
 * @returns Nesting result with SVG and placement data
 */
export async function runNesting(
  files: DxfFileData[],
  config: NestingConfig
): Promise<NestingResult> {
  // Ensure WASM is initialized
  if (!wasmModule) {
    await initWasm();
  }

  if (!wasmModule) {
    throw new Error('WASM module not initialized');
  }

  console.log('🚀 Starting nesting with WASM...', {
    fileCount: files.length,
    fileNames: files.map(f => f.name),
    config,
  });

  try {
    // Step 1: Convert DXF files to sparrow JSON format using @smart-cut/core
    const { sparrowJson: sparrowInput, holesMap } = await convertToSparrowFormat(files, config);

    console.log('🔍 Sparrow input items count:', sparrowInput?.items?.length || 'N/A',
      'from', files.length, 'DXF files');
    if (sparrowInput?.items) {
      console.log('🔍 Sparrow items detail:', sparrowInput.items.map((item: any) => ({
        id: item.id,
        qty: item.quantity,
        filename: item.metadata?.filename,
        pointCount: item.shape?.data?.length || item.shape?.exterior?.length || 0,
      })));
    }

    // Step 2: Prepare config for WASM
    const wasmConfig: Record<string, unknown> = {
      time_limit: config.timeLimitSecs || 60,
      seed: config.seed || null,
      use_early_termination: config.useEarlyTermination !== false,
      n_workers: 1, // WASM is single-threaded
      mode: config.mode || 'quick',
    };

    // Add multi-bin config if provided
    if (config.multiBin) {
      wasmConfig.multi_bin = {
        max_sheet_width: config.multiBin.maxSheetWidth,
        max_sheet_height: config.multiBin.maxSheetHeight,
      };
    }

    console.log('📦 Calling WASM nesting engine...');

    // Step 3: Call WASM function
    const sparrowJsonString = JSON.stringify(sparrowInput);
    const resultJson = wasmModule.run_nesting_wasm(
      sparrowJsonString,
      JSON.stringify(wasmConfig)
    );

    const wasmResult: WasmNestingResult = JSON.parse(resultJson);

    // Convert snake_case to camelCase
    const result: NestingResult = {
      svg: wasmResult.svg,
      utilization: wasmResult.utilization,
      stripWidth: wasmResult.strip_width,
      stripHeight: wasmResult.strip_height,
      placements: wasmResult.placements.map(p => ({
        itemId: p.item_id,
        x: p.x,
        y: p.y,
        rotation: p.rotation,
      })),
      computationTimeSecs: wasmResult.computation_time_secs,
    };

    // Map multi-bin result if present
    if (wasmResult.multi_bin_result) {
      const mbr = wasmResult.multi_bin_result;
      result.multiBinResult = {
        bins: mbr.bins.map(bin => ({
          binIndex: bin.bin_index,
          widthUsed: bin.width_used,
          height: bin.height,
          maxWidth: bin.max_width,
          placedItems: bin.placed_items.map(bp => ({
            itemId: bp.item_id,
            x: bp.x,
            y: bp.y,
            rotation: bp.rotation,
            originalStripX: bp.original_strip_x,
          })),
          utilization: bin.utilization,
        })),
        totalSheets: mbr.total_sheets,
        overallUtilization: mbr.overall_utilization,
        unplacedItemIds: mbr.unplaced_item_ids,
      };
    }

    // Post-process: inject holes into SVG
    if (holesMap.size > 0) {
      console.log(`🕳️ Injecting holes for ${holesMap.size} items into SVG...`);
      const exteriorMap = buildExteriorMap(sparrowJsonString);
      result.svg = injectHolesIntoSvg(
        result.svg,
        holesMap,
        result.placements,
        exteriorMap
      );
    }

    console.log('✅ Nesting completed:', {
      utilization: result.utilization,
      computationTime: result.computationTimeSecs,
      svgLength: result.svg.length,
    });

    return result;
  } catch (error) {
    console.error('❌ Nesting failed:', error);
    throw new Error(`Nesting failed: ${error}`);
  }
}

/**
 * Convert DXF files to sparrow ExtSPInstance format
 *
 * Uses the core DXF converter to extract geometry from DXF content
 */
async function convertToSparrowFormat(files: DxfFileData[], config: NestingConfig): Promise<{
  sparrowJson: { name: string; items: any[]; strip_height: number };
  holesMap: Map<number, [number, number][][]>;
}> {
  // Separate files: those with pre-extracted polygons vs raw DXF
  const preExtracted = files.filter(f => f.partPolygon?.exterior?.length);
  const rawDxf = files.filter(f => !f.partPolygon?.exterior?.length);

  let sparrowItems: any[] = [];
  const holesMap = new Map<number, [number, number][][]>();

  // 1. Build sparrow items directly from pre-extracted polygons (multi-part splits)
  for (const file of preExtracted) {
    const poly = file.partPolygon!;
    const holes = poly.holes || [];
    const itemId = sparrowItems.length;

    let shape: any;
    if (holes.length > 0) {
      shape = {
        type: 'polygon',
        data: {
          outer: poly.exterior,
          inner: holes,
        },
      };
      holesMap.set(itemId, holes);
    } else {
      shape = {
        type: 'simple_polygon',
        data: poly.exterior,
      };
    }

    sparrowItems.push({
      id: itemId,
      demand: file.quantity,
      dxf: file.id,
      allowed_orientations: [0.0, 90.0, 180.0, 270.0],
      shape,
    });
    console.log(`  ✓ Pre-extracted polygon for "${file.name}": ${poly.exterior.length} points, holes=${holes.length}, qty=${file.quantity}`);
  }

  // 2. Convert raw DXF files through the converter
  if (rawDxf.length > 0) {
    const { convertDxfToJson } = await import('@smart-cut/core');

    const fileInputs = rawDxf.map(file => ({
      name: file.id,
      content: file.content,
      quantity: file.quantity,
    }));

    const result = await convertDxfToJson(fileInputs, {
      stripHeight: config.stripHeight,
    });

    if (result.success && result.json) {
      // Re-number IDs to continue from pre-extracted items
      for (const item of result.json.items) {
        const newId = sparrowItems.length;
        // Re-map holes from original converter item ID to new consecutive ID
        if (result.holesMap) {
          const originalHoles = result.holesMap.get(item.id);
          if (originalHoles && originalHoles.length > 0) {
            holesMap.set(newId, originalHoles as [number, number][][]);
          }
        }
        item.id = newId;
        sparrowItems.push(item);
      }
    } else if (preExtracted.length === 0) {
      // Only fail if we have no pre-extracted items either
      const errorMessages = result.errors.map((e: any) => `[${e.file}] ${e.stage}: ${e.message}`).join('; ');
      throw new Error(`DXF conversion failed: ${errorMessages}`);
    }
  }

  if (sparrowItems.length === 0) {
    throw new Error('No items to nest after conversion');
  }

  // Build final sparrow JSON
  return {
    sparrowJson: {
      name: 'dxf_conversion',
      items: sparrowItems,
      strip_height: config.stripHeight || 6000,
    },
    holesMap,
  };
}

/**
 * Test if WASM is available and working
 */
export async function testWasm(): Promise<boolean> {
  try {
    await initWasm();
    if (!wasmModule) {
      return false;
    }

    // Test the greet function
    const message = wasmModule.greet('World');
    console.log('WASM test:', message);

    return true;
  } catch (error) {
    console.error('WASM test failed:', error);
    return false;
  }
}
