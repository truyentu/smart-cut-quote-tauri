/**
 * Nesting Service
 *
 * Provides functions for DXF conversion and nesting optimization.
 * Uses integrated TypeScript DXF converter and Rust nesting engine.
 * No external CLI processes are spawned.
 */

import { getAppPlatform } from '../platform';
import {
  convertMultipleDxf,
  getLaserTechParamsForThickness,
  type ConvertDxfContentResult,
} from '../lib/dxf-converter';
import {
  DxfFile,
  NestingResult as NestingResultType,
  type NestingItemSource,
  type RotationMode,
  type SheetSpec,
} from '../types/quote';
import {
  injectHolesIntoSvg,
  buildExteriorMap,
  stripSparrowDebugText,
} from '../lib/svgHoleInjector';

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

export interface AssortedNestingOptions {
  sheets?: SheetSpec[];
  allowStandardFallback?: boolean;
}

export interface CommonLineNestingOptions {
  enabled: boolean;
  kerfMm?: number;
}

// Backend types (must match Rust structs)
interface NestingInput {
  json_input: string;
  time_limit?: number;
  seed?: number;
  use_early_termination?: boolean;
  n_workers?: number;
  mode?: string;
  part_spacing?: number;
  sheet_margin?: number;
  rotation_mode?: RotationMode;
  enable_part_in_hole?: boolean;
  enable_hybrid_rect?: boolean;
  enable_pre_pairing?: boolean;
  enable_common_line?: boolean;
  common_line_kerf_mm?: number;
  multi_bin?: {
    max_sheet_width: number;
    max_sheet_height: number;
    spacing: number;
    sheets?: Array<{
      id?: string;
      label?: string;
      width: number;
      height: number;
      quantity?: number;
      is_remnant?: boolean;
    }>;
    allow_standard_fallback?: boolean;
  };
}

interface PlacedItem {
  item_id: number;
  rotation_degrees: number;
  position_x: number;
  position_y: number;
  reflected?: boolean;
  ext_transform?: boolean;
  nested_in_hole_of?: number;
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
  solver_used?: string;
  paired_items_count?: number;
  shared_cut_length_mm?: number;
  common_line_enabled?: boolean;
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
        reflected?: boolean;
        ext_transform?: boolean;
        nested_in_hole_of?: number;
      }>;
      utilization: number;
      svg_string?: string;
      sheet_id?: string;
      sheet_label?: string;
      is_remnant?: boolean;
      usable_remnant_width?: number;
    }>;
    total_sheets: number;
    overall_utilization: number;
    unplaced_item_ids: number[];
    effective_sheets?: number;
    usable_remnant_width?: number;
    usable_remnant_height?: number;
    remnant_sheets_used?: number;
    remnant_area_mm2?: number;
    standard_area_mm2?: number;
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
  sheetWidth?: number,
  rotationMode: RotationMode = 'auto',
  sheetMargin?: number,
  assortedOptions?: AssortedNestingOptions,
  commonLineOptions?: CommonLineNestingOptions
): Promise<NestingWorkflowResult> {
  try {
    console.log('Starting nesting workflow for ' + files.length + ' files...');

    // Step 1 & 2: Build nesting items
    // Split parts and verified MiniCAD working copies already carry their polygon.
    // For regular files, read DXF content and run converter pipeline.
    console.log('Step 1: Preparing nesting items...');

    const splitPartFiles = files.filter(f => f.partPolygon?.exterior?.length);
    const regularFiles = files.filter(f => !f.partPolygon?.exterior?.length);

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

    // Track holes for SVG post-processing & exact itemId -> source file mapping for Package B DXF export
    const holesMap = new Map<number, [number, number][][]>();
    const itemSources: NestingItemSource[] = [];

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
      const hasGrainLock = Boolean(
        file.sheetMetalMeta?.hasDirectionalGrain ??
          file.sheetMetalMeta?.dfmWarnings?.some(
            (w) =>
              w.code === 'SURFACE_GRAIN_OR_CSINK_NO_MIRROR' &&
              (w.severity === 'info' || /grain|thớ/i.test(`${w.messageEn} ${w.messageVi}`)),
          ),
      );
      const preferredCleanCutPath =
        (file.editVersion ?? 1) <= 1 && file.sheetMetalMeta?.cleanCutDxfPath
          ? file.sheetMetalMeta.cleanCutDxfPath
          : undefined;
      const item = {
        id: itemId,
        demand: file.quantity || 1,
        dxf: file.name,
        allowed_orientations: hasGrainLock ? [0.0, 180.0] : [0.0, 90.0, 180.0, 270.0],
        shape,
      };

      splitItems.push(item);
      itemSources.push({
        itemId,
        fileId: file.id,
        name: file.name,
        path: file.path,
        ...(preferredCleanCutPath ? { cleanCutDxfPath: preferredCleanCutPath } : {}),
        originalFilePath: file.originalFilePath,
        isFromMultiPart: file.isFromMultiPart,
        originalEntityIds: file.originalEntityIds,
        partPolygon: file.partPolygon,
      });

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
        const readPath =
          (file.editVersion ?? 1) <= 1 && file.sheetMetalMeta?.cleanCutDxfPath
            ? file.sheetMetalMeta.cleanCutDxfPath
            : file.path;
        try {
          const content = await getAppPlatform().files.readTextFile(readPath);
          const filename = file.path.split(/[/\\]/).pop() || 'unknown.dxf';

          fileContents.push({
            name: filename,
            content: content,
            quantity: file.quantity || 1,
          });

          console.log('  Read: ' + filename + ' (' + content.length + ' bytes, qty: ' + file.quantity + ')');
        } catch (error) {
          console.error('  Failed to read ' + file.path + ':', error);
          const reason = error instanceof Error ? error.message : String(error);
          throw new Error('Failed to read file: ' + file.path + ': ' + reason);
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

    // Record exact itemId -> source mapping for regular converted files
    if (conversionResult?.jsonString) {
      try {
        const parsedConv = JSON.parse(conversionResult.jsonString);
        const convItems: Array<{ id: number; dxf?: string }> = parsedConv.items || [];
        convItems.forEach((convItem, idx) => {
          const matchedFile =
            regularFiles[idx] ||
            regularFiles.find(
              (f) =>
                (f.path.split(/[/\\]/).pop() || f.name) === convItem.dxf || f.name === convItem.dxf
            );
          if (matchedFile) {
            const preferredCleanCutPath =
              (matchedFile.editVersion ?? 1) <= 1 && matchedFile.sheetMetalMeta?.cleanCutDxfPath
                ? matchedFile.sheetMetalMeta.cleanCutDxfPath
                : undefined;
            itemSources.push({
              itemId: splitItems.length > 0 ? splitItems.length + idx : convItem.id,
              fileId: matchedFile.id,
              name: matchedFile.name,
              path: matchedFile.path,
              ...(preferredCleanCutPath ? { cleanCutDxfPath: preferredCleanCutPath } : {}),
              originalFilePath: matchedFile.originalFilePath,
              isFromMultiPart: matchedFile.isFromMultiPart,
              originalEntityIds: matchedFile.originalEntityIds,
              partPolygon: matchedFile.partPolygon,
            });
          }
        });
      } catch {
        // Non-fatal: fallback mapping will be resolved from files list during DXF export
      }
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

    // Step 3: Run nesting optimization using integrated Rust engine
    console.log('Step 3: Running nesting optimization with time_limit=' + timeLimit + 's...');
    const validAssortedSheets = (assortedOptions?.sheets || []).filter(
      (s) => s.width > 1 && s.height > 1 && (s.quantity === undefined || s.quantity > 0)
    );
    const hasAssorted = validAssortedSheets.length > 0;
    const multiBinPayload = hasAssorted
      ? {
        max_sheet_width: sheetWidth || Math.max(stripHeight, 2440),
        max_sheet_height: stripHeight,
        spacing: partSpacing,
        sheets: validAssortedSheets.map((s) => ({
          id: s.id,
          label: s.label,
          width: s.width,
          height: s.height,
          quantity: s.quantity,
          is_remnant: Boolean(s.isRemnant),
        })),
        allow_standard_fallback: assortedOptions?.allowStandardFallback ?? true,
      }
      : sheetWidth
        ? {
          max_sheet_width: sheetWidth,
          max_sheet_height: stripHeight,
          spacing: partSpacing,
        }
        : undefined;

    const enableCommonLine = Boolean(commonLineOptions?.enabled);
    const commonLineKerfMm = Math.max(0, commonLineOptions?.kerfMm ?? 0);

    const nestingInput: NestingInput = {
      json_input: finalJsonString,
      time_limit: Math.max(1, timeLimit),
      seed: undefined,
      use_early_termination: true,
      n_workers: 4,
      mode: mode,
      part_spacing: partSpacing,
      sheet_margin: sheetMargin,
      rotation_mode: rotationMode,
      enable_common_line: enableCommonLine,
      common_line_kerf_mm: commonLineKerfMm,
      multi_bin: multiBinPayload,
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

    const nestingOutput = await getAppPlatform().compute.runNestingIntegrated<
      NestingInput & Record<string, unknown>,
      NestingOutput
    >(nestingInput as NestingInput & Record<string, unknown>);

    const timeStr = nestingOutput.computation_time_secs.toFixed(2);
    const utilStr = (nestingOutput.utilization * 100).toFixed(1);
    const widthStr = nestingOutput.strip_width.toFixed(1);
    const heightStr = nestingOutput.strip_height.toFixed(1);

    console.log('  Nesting completed: ' + nestingOutput.total_items_placed + ' items placed in ' + timeStr + 's');
    console.log('  Utilization: ' + utilStr + '%');
    console.log('  Strip dimensions: ' + widthStr + ' x ' + heightStr + 'mm');

    const exteriorMap = buildExteriorMap(finalJsonString);
    const itemCentroids: Record<number, { cx: number; cy: number }> = {};
    for (const [id, info] of exteriorMap.entries()) {
      itemCentroids[id] = info.centroid;
    }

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
        reflected: item.reflected,
        extTransform: item.ext_transform,
        nestedInHoleOf: item.nested_in_hole_of,
      })),
      svgPath: '', // No file path, using blob URL instead
      svgString: nestingOutput.svg_string, // Save SVG string for database persistence
      solverUsed: nestingOutput.solver_used,
      pairedItemsCount: nestingOutput.paired_items_count,
      sharedCutLengthMm: nestingOutput.shared_cut_length_mm,
      commonLineEnabled: nestingOutput.common_line_enabled,
      commonLineKerfMm: nestingOutput.common_line_enabled ? commonLineKerfMm : undefined,
      itemSources,
      itemCentroids,
      multiBinResult: nestingOutput.multi_bin_result ? {
        bins: nestingOutput.multi_bin_result.bins.map((bin) => {
          const mappedBinItems = bin.placed_items.map((p) => ({
            itemId: p.item_id,
            x: p.x,
            y: p.y,
            rotation: p.rotation_degrees,
            originalStripX: p.original_strip_x,
            reflected: p.reflected,
            extTransform: p.ext_transform,
            nestedInHoleOf: p.nested_in_hole_of,
          }));
          const rawBinSvg =
            bin.svg_string && holesMap.size > 0
              ? injectHolesIntoSvg(bin.svg_string, holesMap, mappedBinItems, exteriorMap)
              : bin.svg_string;
          const binSvg = rawBinSvg ? stripSparrowDebugText(rawBinSvg) : rawBinSvg;
          return {
            binIndex: bin.bin_index,
            widthUsed: bin.width_used,
            height: bin.height,
            maxWidth: bin.max_width,
            placedItems: mappedBinItems,
            utilization: bin.utilization,
            svgString: binSvg,
            sheetId: bin.sheet_id,
            sheetLabel: bin.sheet_label,
            isRemnant: bin.is_remnant,
            usableRemnantWidth: bin.usable_remnant_width,
          };
        }),
        totalSheets: nestingOutput.multi_bin_result.total_sheets,
        overallUtilization: nestingOutput.multi_bin_result.overall_utilization,
        unplacedItemIds: nestingOutput.multi_bin_result.unplaced_item_ids,
        effectiveSheets: nestingOutput.multi_bin_result.effective_sheets,
        usableRemnantWidth: nestingOutput.multi_bin_result.usable_remnant_width,
        usableRemnantHeight: nestingOutput.multi_bin_result.usable_remnant_height,
        remnantSheetsUsed: nestingOutput.multi_bin_result.remnant_sheets_used,
        remnantAreaMm2: nestingOutput.multi_bin_result.remnant_area_mm2,
        standardAreaMm2: nestingOutput.multi_bin_result.standard_area_mm2,
      } : undefined,
    };

    // Create blob URL from SVG string if available
    let svgUrl: string | undefined;
    if (nestingOutput.svg_string) {
      let svgString = stripSparrowDebugText(nestingOutput.svg_string);

      // Post-process: inject holes into SVG
      if (holesMap.size > 0) {
        console.log(`  Injecting holes for ${holesMap.size} items into SVG...`);
        svgString = injectHolesIntoSvg(
          svgString,
          holesMap,
          resultData.placements,
          exteriorMap
        );
      }
      // Update cleaned svgString in result for persistence
      resultData.svgString = svgString;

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
  sheetWidth?: number,
  rotationMode: RotationMode = 'auto',
  autoTechSpacing: boolean = false,
  assortedOptions?: AssortedNestingOptions,
  commonLineOptions?: CommonLineNestingOptions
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

      const techParams =
        autoTechSpacing && batchInfo.materialThickness > 0
          ? getLaserTechParamsForThickness(batchInfo.materialThickness)
          : null;
      const effectiveSpacing = techParams ? techParams.partSpacingMm : partSpacing;
      const effectiveMargin = techParams ? techParams.sheetMarginMm : undefined;

      const nestingResult = await runNestingWorkflow(
        batchInfo.files,
        stripHeight,
        effectiveSpacing,
        timeLimit,
        mode,
        sheetWidth,
        rotationMode,
        effectiveMargin,
        assortedOptions,
        commonLineOptions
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
        ? failedBatches + ' batch(es) failed to complete: ' + batchResults
          .filter(batch => !batch.nestingResult.success)
          .map(batch => batch.batchKey + ': ' + batch.nestingResult.error)
          .join('; ')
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
