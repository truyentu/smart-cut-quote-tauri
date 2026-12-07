import { describe, it, expect } from 'vitest';
import { mapWasmNestingToDesktopOutput, type RawWasmNestingResult } from '../web/wasmOutputMapper';

describe('mapWasmNestingToDesktopOutput', () => {
  it('maps single-strip and multi-bin WASM snake_case fields cleanly to Desktop NestingOutput', () => {
    const raw: RawWasmNestingResult = {
      svg: '<svg id="strip"></svg>',
      utilization: 76.4,
      strip_width: 1220,
      strip_height: 2440,
      computation_time_secs: 4.2,
      solver_used: 'hybrid-sparrow',
      paired_items_count: 2,
      shared_cut_length_mm: 340.5,
      placements: [
        { item_id: 0, x: 10, y: 20, rotation: 90, reflected: false, ext_transform: true, nested_in_hole_of: 1 },
      ],
      multi_bin_result: {
        total_sheets: 1,
        overall_utilization: 0.764,
        unplaced_item_ids: [],
        effective_sheets: 0.85,
        usable_remnant_width: 360,
        usable_remnant_height: 1220,
        remnant_sheets_used: 1,
        remnant_area_mm2: 500000,
        standard_area_mm2: 0,
        bins: [
          {
            bin_index: 0,
            width_used: 860,
            height: 1220,
            max_width: 1220,
            utilization: 0.764,
            svg_string: '<svg id="bin0"></svg>',
            sheet_id: 'rem_1',
            sheet_label: 'Inox lẻ 1220x1220',
            is_remnant: true,
            usable_remnant_width: 360,
            placed_items: [
              { item_id: 0, x: 10, y: 20, rotation: 90, original_strip_x: 10, ext_transform: true, nested_in_hole_of: 1 },
            ],
          },
        ],
      },
    };

    const mapped = mapWasmNestingToDesktopOutput(raw, 'batch_1', 1);
    expect(mapped.svg_string).toBe('<svg id="strip"></svg>');
    expect(mapped.utilization).toBeCloseTo(0.764, 5);
    expect(mapped.total_items_placed).toBe(1);
    expect(mapped.layouts[0]).toMatchObject({
      item_id: 0,
      position_x: 10,
      position_y: 20,
      rotation_degrees: 90,
      ext_transform: true,
      nested_in_hole_of: 1,
    });
    expect(mapped.multi_bin_result?.bins[0].placed_items[0].rotation_degrees).toBe(90);
    expect(mapped.multi_bin_result?.remnant_sheets_used).toBe(1);
  });
});
