export interface RawWasmPlacement {
  item_id: number;
  x: number;
  y: number;
  rotation: number;
  reflected?: boolean;
  ext_transform?: boolean;
  nested_in_hole_of?: number;
}

export interface RawWasmBinPlacement {
  item_id: number;
  x: number;
  y: number;
  rotation: number;
  original_strip_x: number;
  reflected?: boolean;
  ext_transform?: boolean;
  nested_in_hole_of?: number;
}

export interface RawWasmNestingResult {
  svg: string;
  utilization: number;
  strip_width: number;
  strip_height: number;
  placements: RawWasmPlacement[];
  computation_time_secs: number;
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
      placed_items: RawWasmBinPlacement[];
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

export function mapWasmNestingToDesktopOutput(
  raw: RawWasmNestingResult,
  instanceName = 'web_nesting',
  itemsRequested?: number,
) {
  const unplaced = raw.multi_bin_result?.unplaced_item_ids ?? [];
  return {
    instance_name: instanceName,
    strip_width: raw.strip_width,
    strip_height: raw.strip_height,
    total_items_placed: raw.placements.length,
    layouts: raw.placements.map((p) => ({
      item_id: p.item_id,
      position_x: p.x,
      position_y: p.y,
      rotation_degrees: p.rotation,
      reflected: p.reflected,
      ext_transform: p.ext_transform,
      nested_in_hole_of: p.nested_in_hole_of,
    })),
    // Note: smart-cut-wasm computes top-level `utilization` as percentage (0..100),
    // whereas Desktop `NestingOutput.utilization` uses ratio (0..1).
    utilization: raw.utilization / 100,
    computation_time_secs: raw.computation_time_secs,
    status: unplaced.length === 0 ? 'Complete' : 'Partial',
    items_requested: itemsRequested ?? raw.placements.length + unplaced.length,
    unplaced_item_ids: unplaced,
    svg_string: raw.svg,
    solver_used: raw.solver_used,
    paired_items_count: raw.paired_items_count,
    shared_cut_length_mm: raw.shared_cut_length_mm,
    common_line_enabled: raw.common_line_enabled,
    multi_bin_result: raw.multi_bin_result
      ? {
          ...raw.multi_bin_result,
          bins: raw.multi_bin_result.bins.map((b) => ({
            ...b,
            placed_items: b.placed_items.map((bp) => ({
              item_id: bp.item_id,
              x: bp.x,
              y: bp.y,
              rotation_degrees: bp.rotation,
              original_strip_x: bp.original_strip_x,
              reflected: bp.reflected,
              ext_transform: bp.ext_transform,
              nested_in_hole_of: bp.nested_in_hole_of,
            })),
          })),
        }
      : undefined,
  };
}
