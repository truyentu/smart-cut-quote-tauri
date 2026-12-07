//! Phase 2: Multi-Sheet Bin Packing & Usable Remnant Evaluator
//!
//! Provides both:
//! 1. Single-pass strip splitting (`split_strip_into_bins`) for fast checks.
//! 2. Helper structures (`MultiBinConfig`, `MultiBinResult`, `BinResult`, `BinPlacement`)
//!    used by the Iterative True Multi-Sheet Packer in `mod.rs`, which guarantees
//!    zero boundary-straddling dropped items across finite sheets and evaluates
//!    `BinPackingWithLeftovers` (`effective_sheets`, `usable_remnant_width`).

use log::info;
use serde::{Deserialize, Serialize};

pub const DEFAULT_MIN_USABLE_REMNANT_MM: f64 = 300.0;

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct SheetSpec {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub width: f64,
    pub height: f64,
    /// Available sheet count; `None` means unlimited supply.
    #[serde(default)]
    pub quantity: Option<usize>,
    /// True if this sheet is a leftover remnant (prioritized before standard sheets).
    #[serde(default)]
    pub is_remnant: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct MultiBinConfig {
    pub max_sheet_width: f64,
    pub max_sheet_height: f64,
    pub spacing: f64,
    /// Optional heterogeneous sheet & remnant inventory list (Phase 5).
    #[serde(default)]
    pub sheets: Option<Vec<SheetSpec>>,
    /// When `sheets` are provided and exhausted, automatically supplement
    /// with unlimited standard sheets (`max_sheet_width x max_sheet_height`).
    #[serde(default)]
    pub allow_standard_fallback: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MultiBinResult {
    pub bins: Vec<BinResult>,
    pub total_sheets: usize,
    pub overall_utilization: f64,
    pub unplaced_item_ids: Vec<usize>,
    /// Effective fractional sheet count (normalized to standard sheet area after crediting usable remnants)
    pub effective_sheets: f64,
    /// Width (mm) of the largest contiguous usable rectangular offcut (0 if < 300mm)
    pub usable_remnant_width: f64,
    /// Height (mm) of that usable rectangular offcut (0 if `usable_remnant_width == 0`)
    #[serde(default)]
    pub usable_remnant_height: f64,
    /// Number of remnant sheets consumed in this layout
    #[serde(default)]
    pub remnant_sheets_used: usize,
    /// Billable area (mm²) consumed from remnant sheets (after crediting offcuts >= 300mm)
    #[serde(default)]
    pub remnant_area_mm2: f64,
    /// Billable area (mm²) consumed from non-remnant sheets (after crediting offcuts >= 300mm)
    #[serde(default)]
    pub standard_area_mm2: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BinResult {
    pub bin_index: usize,
    pub width_used: f64,
    pub height: f64,
    pub max_width: f64,
    pub placed_items: Vec<BinPlacement>,
    pub utilization: f64,
    pub svg_string: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sheet_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sheet_label: Option<String>,
    #[serde(default)]
    pub is_remnant: bool,
    #[serde(default)]
    pub usable_remnant_width: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BinPlacement {
    pub item_id: usize,
    pub x: f64,
    pub y: f64,
    pub rotation_degrees: f64,
    pub original_strip_x: f64,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub reflected: bool,
    #[serde(default)]
    pub ext_transform: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nested_in_hole_of: Option<usize>,
}

pub struct ItemPlacementInfo {
    pub item_id: usize,
    pub x: f64,
    pub y: f64,
    pub rotation_degrees: f64,
    pub reflected: bool,
    pub nested_in_hole_of: Option<usize>,
    pub bbox_x_min: f64,
    pub bbox_width: f64,
    pub bbox_height: f64,
    pub area: f64,
}

/// Finalize `MultiBinResult` summary metrics (`overall_utilization`, per-bin & best
/// `usable_remnant_width`/`usable_remnant_height`, `remnant_area_mm2`, `standard_area_mm2`,
/// and `effective_sheets` normalized against reference sheet `ref_width x ref_height`).
pub fn finalize_multi_bin_metrics(
    mut bins: Vec<BinResult>,
    ref_height: f64,
    ref_width: f64,
    unplaced: Vec<usize>,
) -> MultiBinResult {
    let total_sheets = bins.len();
    let mut total_sheet_area = 0.0_f64;
    let mut total_item_area = 0.0_f64;
    let mut remnant_sheets_used = 0usize;
    let mut remnant_area_mm2 = 0.0_f64;
    let mut standard_area_mm2 = 0.0_f64;

    let mut best_remnant_w = 0.0_f64;
    let mut best_remnant_h = 0.0_f64;
    let mut best_remnant_area = 0.0_f64;

    for b in bins.iter_mut() {
        let bin_sheet_area = (b.max_width * b.height).max(0.0);
        total_sheet_area += bin_sheet_area;
        total_item_area += b.utilization * bin_sheet_area;

        let raw_rem = (b.max_width - b.width_used).max(0.0);
        let rem_w = if raw_rem >= DEFAULT_MIN_USABLE_REMNANT_MM {
            raw_rem
        } else {
            0.0
        };
        b.usable_remnant_width = rem_w;

        let rem_area = rem_w * b.height;
        if rem_w > 0.0 && rem_area >= best_remnant_area {
            best_remnant_area = rem_area;
            best_remnant_w = rem_w;
            best_remnant_h = b.height;
        }

        let billable_w = if rem_w > 0.0 {
            b.width_used.clamp(0.0, b.max_width)
        } else {
            b.max_width
        };
        let billable_area = billable_w * b.height;

        if b.is_remnant {
            remnant_sheets_used += 1;
            remnant_area_mm2 += billable_area;
        } else {
            standard_area_mm2 += billable_area;
        }
    }

    let overall_utilization = if total_sheet_area > 0.0 {
        total_item_area / total_sheet_area
    } else {
        0.0
    };

    let ref_sheet_area = (ref_width * ref_height).max(1.0);
    let effective_sheets = if total_sheets == 0 {
        0.0
    } else {
        (remnant_area_mm2 + standard_area_mm2) / ref_sheet_area
    };

    MultiBinResult {
        bins,
        total_sheets,
        overall_utilization,
        unplaced_item_ids: unplaced,
        effective_sheets,
        usable_remnant_width: best_remnant_w,
        usable_remnant_height: best_remnant_h,
        remnant_sheets_used,
        remnant_area_mm2,
        standard_area_mm2,
    }
}

pub fn split_strip_into_bins(
    placements: &[ItemPlacementInfo],
    strip_height: f64,
    config: &MultiBinConfig,
) -> MultiBinResult {
    if placements.is_empty() || config.max_sheet_width <= 0.0 {
        return MultiBinResult {
            bins: vec![],
            total_sheets: 0,
            overall_utilization: 0.0,
            unplaced_item_ids: vec![],
            effective_sheets: 0.0,
            usable_remnant_width: 0.0,
            usable_remnant_height: 0.0,
            remnant_sheets_used: 0,
            remnant_area_mm2: 0.0,
            standard_area_mm2: 0.0,
        };
    }

    let max_width = config.max_sheet_width;
    let mut bin_items: Vec<Vec<(BinPlacement, f64, f64)>> = Vec::new();
    let mut unplaced: Vec<usize> = Vec::new();

    let mut sorted_placements: Vec<&ItemPlacementInfo> = placements.iter().collect();
    sorted_placements.sort_by(|a, b| {
        a.bbox_x_min
            .partial_cmp(&b.bbox_x_min)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    for item in sorted_placements {
        let left_edge = item.bbox_x_min.max(0.0);
        let right_edge = item.bbox_x_min + item.bbox_width;

        let bin_index = (left_edge / max_width).floor() as usize;
        let bin_start_x = bin_index as f64 * max_width;
        let bin_end_x = bin_start_x + max_width;

        if right_edge > bin_end_x + 1e-3 {
            info!(
                "Item {} spans sheet boundary (left={:.1}, right={:.1}, bin_end={:.1})",
                item.item_id, left_edge, right_edge, bin_end_x
            );
            unplaced.push(item.item_id);
            continue;
        }

        while bin_items.len() <= bin_index {
            bin_items.push(Vec::new());
        }

        let local_tx = item.x - bin_start_x;
        let local_right_edge = (right_edge - bin_start_x).min(max_width);

        bin_items[bin_index].push((
            BinPlacement {
                item_id: item.item_id,
                x: local_tx,
                y: item.y,
                rotation_degrees: item.rotation_degrees,
                original_strip_x: item.x,
                reflected: item.reflected,
                ext_transform: true,
                nested_in_hole_of: item.nested_in_hole_of,
            },
            item.area,
            local_right_edge,
        ));
    }

    let sheet_area = max_width * strip_height;
    let bin_results: Vec<BinResult> = bin_items
        .into_iter()
        .enumerate()
        .filter(|(_, items)| !items.is_empty())
        .map(|(idx, items)| {
            let width_used = items
                .iter()
                .map(|(_, _, right_edge)| *right_edge)
                .fold(0.0_f64, f64::max);
            let bin_item_area: f64 = items.iter().map(|(_, area, _)| *area).sum();
            let utilization = if sheet_area > 0.0 {
                bin_item_area / sheet_area
            } else {
                0.0
            };
            let placed_items: Vec<BinPlacement> = items.into_iter().map(|(p, _, _)| p).collect();
            BinResult {
                bin_index: idx,
                width_used,
                height: strip_height,
                max_width,
                placed_items,
                utilization,
                svg_string: None,
                sheet_id: None,
                sheet_label: None,
                is_remnant: false,
                usable_remnant_width: 0.0,
            }
        })
        .collect();

    finalize_multi_bin_metrics(bin_results, strip_height, max_width, unplaced)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_width_used_and_usable_remnant_calculation() {
        let config = MultiBinConfig {
            max_sheet_width: 2440.0,
            max_sheet_height: 1220.0,
            spacing: 5.0,
            sheets: None,
            allow_standard_fallback: None,
        };
        let placements = vec![
            ItemPlacementInfo {
                item_id: 0,
                x: 110.0,
                y: 85.0,
                rotation_degrees: 0.0,
                reflected: false,
                nested_in_hole_of: None,
                bbox_x_min: 10.0,
                bbox_width: 200.0,
                bbox_height: 150.0,
                area: 30000.0,
            },
            ItemPlacementInfo {
                item_id: 1,
                x: 400.0,
                y: 110.0,
                rotation_degrees: 0.0,
                reflected: false,
                nested_in_hole_of: None,
                bbox_x_min: 250.0,
                bbox_width: 350.0,
                bbox_height: 200.0,
                area: 70000.0,
            },
        ];
        let result = split_strip_into_bins(&placements, 1220.0, &config);
        assert_eq!(result.total_sheets, 1);
        assert!((result.bins[0].width_used - 600.0).abs() < 1e-6);
        assert!((result.usable_remnant_width - 1840.0).abs() < 1e-6);
        assert!((result.effective_sheets - (600.0 / 2440.0)).abs() < 1e-6);
    }
}
