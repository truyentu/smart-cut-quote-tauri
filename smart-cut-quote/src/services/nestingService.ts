/**
 * Nesting Service
 *
 * Provides functions for DXF conversion and nesting optimization.
 * Uses integrated TypeScript DXF converter and Rust nesting engine.
 * No external CLI processes are spawned.
 */

import { invoke } from '@tauri-apps/api/core';
import { readTextFile, writeTextFile, BaseDirectory } from '@tauri-apps/plugin-fs';
import { convertMultipleDxf, type ConvertDxfContentResult } from '../lib/dxf-converter';
import { DxfFile, NestingResult as NestingResultType } from '../types/quote';
import { injectHolesIntoSvg, buildExteriorMap } from '../lib/svgHoleInjector';

// ============================================================================
// Types
// ============================================================================

interface NestingWorkflowResult {
  success: boolean;
  data?: NestingResultType;
  svgUrl?: string;
  error?: string;
}

interface BatchInfo {
  batchKey: string;
  materialGroup: string;
  materialGrade: string;
  materialThickness: number;
  files: DxfFile[];
}

interface BatchedNestingResult {
  batchKey: string;
  materialGroup: string;
  materialGrade: string;
  materialThickness: number;
  files: DxfFile[];
  nestingResult: NestingWorkflowResult;
}

interface BatchedNestingWorkflowResult {
  success: boolean;
  batches: BatchedNestingResult[];
  totalBatches: number;
  successfulBatches: number;
  failedBatches: number;
  error?: string;
}

// Backend types (must match Rust structs)
interface NestingInput {
  json_input: string;
  time_limit?: number;
  seed?: number;
  use_early_termination?: boolean;
  n_workers?: number;
  mode?: string;
  multi_bin?: {
    max_sheet_width: number;
    max_sheet_height: number;
    spacing: number;
  };
}

interface PlacedItem {
  item_id: number;
  rotation_degrees: number;
  position_x: number;
  position_y: number;
}

interface NestingOutput {
  instance_name: string;
  strip_width: number;
  strip_height: number;
  total_items_placed: number;
  layouts: PlacedItem[];
  utilization: number;
  computation_time_secs: number;
  status?: string;
  items_requested?: number;
  unplaced_item_ids: number[];
  svg_string?: string;
  multi_bin_result?: {
    bins: Array<{
      bin_index: number;
      width_used: number;
      height: number;
      max_width: number;
      placed_items: Array<{
        item_id: number;
        x: number;
        y: number;
        rotation_degrees: number;
        original_strip_x: number;
      }>;
      utilization: number;
    }>;
    total_sheets: number;
    overall_utilization: number;
    unplaced_item_ids: number[];
  };
}

// ============================================================================
// Main Workflow Functions
// ============================================================================

/**
 * Complete nesting workflow: Convert DXF -> Run Nesting -> Return Results
 *
 * This function runs entirely in-memory without spawning external processes:
 * 1. Read DXF files from disk
 * 2. Convert to JSON using TypeScript DXF converter (frontend)
 * 3. Run nesting optimization using integrated Rust engine (backend)
 * 4. Return structured results
 */
export async function runNestingWorkflow(
  files: DxfFile[],
  stripHeight: number = 6000,
  partSpacing: number = 5,
  timeLimit: number = 15,
  mode: 'quick' | 'production' = 'quick',
  sheetWidth?: number
): Promise<NestingWorkflowResult> {
  try {
    console.log('Starting nesting workflow for ' + files.length + ' files...');

    // Step 1 & 2: Build nesting items
    // For split parts (isFromMultiPart + partPolygon), use polygon directly.
    // For regular files, read DXF content and run converter pipeline.
    console.log('Step 1: Preparing nesting items...');

    const splitPartFiles = files.filter(f => f.isFromMultiPart && f.partPolygon?.exterior?.length);
    const regularFiles = files.filter(f => !f.isFromMultiPart || !f.partPolygon?.exterior?.length);

    console.log(`  Split parts: ${splitPartFiles.length}, Regular files: ${regularFiles.length}`);

    // Build sparrow JSON items from split parts directly (no re-parsing!)
    const splitItems: Array<{
      id: number;
      demand: number;
      dxf: string;
      allowed_orientations: number[];
      shape: {
        type: string;
        data: number[][] | { outer: number[][]; inner: number[][][] };
      };
    }> = [];

    // Track holes for SVG post-processing
    const holesMap = new Map<number, [number, number][][]>();

    for (const file of splitPartFiles) {
      const exterior = file.partPolygon!.exterior;
      const holes = file.partPolygon!.holes || [];

      let shape: typeof splitItems[0]['shape'];
      if (holes.length > 0) {
        shape = {
          type: 'polygon',
          data: {
            outer: exterior,
            inner: holes,
          },
        };
      } else {
        shape = {
          type: 'simple_polygon',
          data: exterior,
        };
      }

      const itemId = splitItems.length;
      const item = {
        id: itemId,
        demand: file.quantity || 1,
        dxf: file.name,
        allowed_orientations: [0.0, 90.0, 180.0, 270.0],
        shape,
      };

      splitItems.push(item);

      // Track holes for SVG post-processing
      if (holes.length > 0) {
        holesMap.set(itemId, holes as [number, number][][]);
      }

      console.log(`  Split part: ${file.name} (qty: ${file.quantity}, exterior: ${exterior.length} pts, holes: ${holes.length})`);
    }

    let conversionResult: ConvertDxfContentResult | null = null;

    // Convert regular files through DXF converter pipeline
    if (regularFiles.length > 0) {
      console.log('Step 1b: Reading regular DXF file contents...');
      const fileContents: Array<{
        name: string;
        content: string;
        quantity: number;
      }> = [];

      for (const file of regularFiles) {
        try {
          const content = await readTextFile(file.path);
          const filename = file.path.split(/[/\\]/).pop() || 'unknown.dxf';

          fileContents.push({
            name: filename,
            content: content,
            quantity: file.quantity || 1,
          });

          console.log('  Read: ' + filename + ' (' + content.length + ' bytes, qty: ' + file.quantity + ')');
        } catch (error) {
          console.error('  Failed to read ' + file.path + ':', error);
          throw new Error('Failed to read file: ' + file.path);
        }
      }

      console.log('Step 2: Converting DXF to JSON...');
      conversionResult = await convertMultipleDxf(fileContents, {
        stripHeight: stripHeight,
        spacing: partSpacing,
        arcSegments: 32,
        splineSegments: 100,
        tolerance: 0.5,
        autoClose: true,
        allowRotations: true,
        problemName: 'nesting_job',
      });

      if (!conversionResult.success || !conversionResult.jsonString) {
        const errorMsg = conversionResult.errors.join('; ') || 'DXF conversion failed';
        console.error('Conversion failed:', errorMsg);
        throw new Error(errorMsg);
      }

      // Log warnings if any
      if (conversionResult.warnings.length > 0) {
        console.warn('Conversion warnings:', conversionResult.warnings);
      }

      console.log('  Conversion successful: ' + conversionResult.stats?.totalItems + ' items, ' + conversionResult.stats?.totalPoints + ' points');
    }

    // Merge split items and converter items into final JSON
    let finalJsonString: string;

    if (splitItems.length > 0 && conversionResult?.jsonString) {
      // Merge both sources
      const converterJson = JSON.parse(conversionResult.jsonString);
      // Re-number converter items to continue after split items
      const reNumberedItems = converterJson.items.map((item: any, idx: number) => ({
        ...item,
        id: splitItems.length + idx,
      }));
      converterJson.items = [...splitItems, ...reNumberedItems];
      finalJsonString = JSON.stringify(converterJson);
      console.log(`  Merged: ${splitItems.length} split + ${reNumberedItems.length} converted = ${converterJson.items.length} total items`);
    } else if (splitItems.length > 0) {
      // Only split parts - build sparrow JSON directly
      const sparrowJson = {
        name: 'nesting_job',
        strip_height: stripHeight,
        items: splitItems,
      };
      finalJsonString = JSON.stringify(sparrowJson);
      console.log(`  Split parts only: ${splitItems.length} items`);
    } else if (conversionResult?.jsonString) {
      finalJsonString = conversionResult.jsonString;
    } else {
      throw new Error('No items to nest');
    }

    // Merge holes from converter result (regular files)
    if (conversionResult?.holesMap) {
      for (const [itemId, holes] of conversionResult.holesMap) {
        // Regular file item IDs are re-numbered when merged with split items
        const adjustedId = splitItems.length > 0 ? splitItems.length + itemId : itemId;
        holesMap.set(adjustedId, holes as [number, number][][]);
      }
    }

    if (holesMap.size > 0) {
      console.log(`  Holes tracking: ${holesMap.size} items with holes`);
    }

    // DEBUG: Save the JSON for manual inspection
    try {
      await writeTextFile('debug_nesting_output.json', finalJsonString, {
        baseDir: BaseDirectory.Desktop
      });
      console.log('💾 Saved debug file to Desktop: debug_nesting_output.json');
    } catch (debugError) {
      console.warn('⚠️ Could not save debug file:', debugError);
    }

    // Step 3: Run nesting optimization using integrated Rust engine
    console.log('Step 3: Running nesting optimization with time_limit=' + timeLimit + 's...');
    const nestingInput: NestingInput = {
      json_input: finalJsonString,
      time_limit: mode === 'production' ? Math.max(timeLimit, 60) : timeLimit,
      seed: undefined,
      use_early_termination: true,
      n_workers: 4,
      mode: mode,
      multi_bin: sheetWidth ? {
        max_sheet_width: sheetWidth,
        max_sheet_height: stripHeight,
        spacing: partSpacing,
      } : undefined,
    };

    // Debug: Log the exact payload being sent to backend
    console.log('🚀 Sending to Backend:', {
      time_limit: nestingInput.time_limit,
      seed: nestingInput.seed,
      use_early_termination: nestingInput.use_early_termination,
      n_workers: nestingInput.n_workers,
      json_input_preview: nestingInput.json_input.substring(0, 500) + '...',
      json_input_length: nestingInput.json_input.length,
    });

    const nestingOutput = await invoke<NestingOutput>('run_nesting_integrated', {
      input: nestingInput,
    });

    const timeStr = nestingOutput.computation_time_secs.toFixed(2);
    const utilStr = (nestingOutput.utilization * 100).toFixed(1);
    const widthStr = nestingOutput.strip_width.toFixed(1);
    const heightStr = nestingOutput.strip_height.toFixed(1);

    console.log('  Nesting completed: ' + nestingOutput.total_items_placed + ' items placed in ' + timeStr + 's');
    console.log('  Utilization: ' + utilStr + '%');
    console.log('  Strip dimensions: ' + widthStr + ' x ' + heightStr + 'mm');

    // Step 4: Transform result to UI format
    const resultData: NestingResultType = {
      stripWidth: nestingOutput.strip_width,
      stripHeight: nestingOutput.strip_height,
      utilization: nestingOutput.utilization,
      itemsPlaced: nestingOutput.total_items_placed,
      placements: nestingOutput.layouts.map((item) => ({
        itemId: item.item_id,
        x: item.position_x,
        y: item.position_y,
        rotation: item.rotation_degrees,
      })),
      svgPath: '', // No file path, using blob URL instead
      svgString: nestingOutput.svg_string, // Save SVG string for database persistence
      multiBinResult: nestingOutput.multi_bin_result ? {
        bins: nestingOutput.multi_bin_result.bins.map((bin) => ({
          binIndex: bin.bin_index,
          widthUsed: bin.width_used,
          height: bin.height,
          maxWidth: bin.max_width,
          placedItems: bin.placed_items.map((p) => ({
            itemId: p.item_id,
            x: p.x,
            y: p.y,
            rotation: p.rotation_degrees,
            originalStripX: p.original_strip_x,
          })),
          utilization: bin.utilization,
        })),
        totalSheets: nestingOutput.multi_bin_result.total_sheets,
        overallUtilization: nestingOutput.multi_bin_result.overall_utilization,
        unplacedItemIds: nestingOutput.multi_bin_result.unplaced_item_ids,
      } : undefined,
    };

    // Create blob URL from SVG string if available
    let svgUrl: string | undefined;
    if (nestingOutput.svg_string) {
      let svgString = nestingOutput.svg_string;

      // Post-process: inject holes into SVG
      if (holesMap.size > 0) {
        console.log(`  Injecting holes for ${holesMap.size} items into SVG...`);
        const exteriorMap = buildExteriorMap(finalJsonString);
        svgString = injectHolesIntoSvg(
          svgString,
          holesMap,
          resultData.placements,
          exteriorMap
        );
        // Update svgString in result for persistence
        resultData.svgString = svgString;
      }

      svgUrl = createSvgBlobUrl(svgString);
      console.log('  SVG blob URL created');
    }

    return {
      success: true,
      data: resultData,
      svgUrl,
    };

  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
    console.error('Nesting workflow failed:', error);
    return {
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * Run nesting workflow with automatic batching by Material + Thickness
 *
 * Groups files by material and thickness, then processes each batch separately.
 * This is the main function to use for production workflows.
 */
export async function runNestingWorkflowWithBatching(
  files: DxfFile[],
  stripHeight: number = 6000,
  partSpacing: number = 5,
  timeLimit: number = 60,
  mode: 'quick' | 'production' = 'quick',
  sheetWidth?: number
): Promise<BatchedNestingWorkflowResult> {
  try {
    console.log('Starting batched nesting workflow for ' + files.length + ' files...');

    // Step 1: Group files by Material Group + Thickness
    const batches = new Map<string, BatchInfo>();

    files.forEach((file) => {
      const materialGroup = file.materialGroup || file.material?.name || 'Unknown';
      const materialGrade = file.materialGrade || file.material?.grade || 'Default';
      const materialThickness = file.materialThickness || file.material?.thickness || 0;
      const batchKey = materialGroup + '-' + materialGrade + '-' + materialThickness + 'mm';

      if (!batches.has(batchKey)) {
        batches.set(batchKey, {
          batchKey,
          materialGroup,
          materialGrade,
          materialThickness,
          files: [],
        });
      }

      batches.get(batchKey)!.files.push(file);
    });

    console.log('Created ' + batches.size + ' batches based on Material + Grade + Thickness');

    // Step 2: Process each batch separately
    const batchResults: BatchedNestingResult[] = [];
    let successfulBatches = 0;
    let failedBatches = 0;

    for (const [batchKey, batchInfo] of batches) {
      console.log('Processing batch: ' + batchKey + ' (' + batchInfo.files.length + ' files)');

      const nestingResult = await runNestingWorkflow(
        batchInfo.files,
        stripHeight,
        partSpacing,
        timeLimit,
        mode,
        sheetWidth
      );

      if (nestingResult.success) {
        successfulBatches++;
        console.log('Batch ' + batchKey + ' completed successfully');
      } else {
        failedBatches++;
        console.error('Batch ' + batchKey + ' failed: ' + nestingResult.error);
      }

      batchResults.push({
        batchKey,
        materialGroup: batchInfo.materialGroup,
        materialGrade: batchInfo.materialGrade,
        materialThickness: batchInfo.materialThickness,
        files: batchInfo.files,
        nestingResult,
      });
    }

    console.log('Batched nesting completed: ' + successfulBatches + '/' + batches.size + ' successful');

    return {
      success: failedBatches === 0,
      batches: batchResults,
      totalBatches: batches.size,
      successfulBatches,
      failedBatches,
      error: failedBatches > 0
        ? failedBatches + ' batch(es) failed to complete'
        : undefined,
    };

  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
    console.error('Batched nesting workflow failed:', error);
    return {
      success: false,
      batches: [],
      totalBatches: 0,
      successfulBatches: 0,
      failedBatches: 0,
      error: errorMessage,
    };
  }
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Create a blob URL from SVG string for display in UI
 */
export function createSvgBlobUrl(svgString: string): string {
  const blob = new Blob([svgString], { type: 'image/svg+xml' });
  return URL.createObjectURL(blob);
}

/**
 * Revoke a blob URL when no longer needed
 */
export function revokeSvgBlobUrl(url: string): void {
  if (url.startsWith('blob:')) {
    URL.revokeObjectURL(url);
  }
}

// ============================================================================
// Exports
// ============================================================================

export type {
  NestingWorkflowResult,
  BatchedNestingResult,
  BatchedNestingWorkflowResult,
  NestingInput,
  NestingOutput,
  PlacedItem,
};
