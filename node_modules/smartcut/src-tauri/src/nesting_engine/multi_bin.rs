//! Multi-bin packing post-processor
//!
//! Splits a single strip packing result into multiple fixed-size bins (sheets).
//! This post-processes sparrow's strip packing output to handle real-world
//! material sheets with fixed dimensions.

use serde::{Deserialize, Serialize};
use log::info;

/// Configuration for multi-bin splitting
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct MultiBinConfig {
    /// Maximum sheet width in mm (e.g., 2440 for standard sheet)
    pub max_sheet_width: f64,
    /// Maximum sheet height in mm (e.g., 1220 for standard sheet)
    pub max_sheet_height: f64,
    /// Part spacing / kerf allowance in mm
    pub spacing: f64,
}

/// Result of multi-bin splitting
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MultiBinResult {
    /// Individual bin results
    pub bins: Vec<BinResult>,
    /// Total number of sheets needed
    pub total_sheets: usize,
    /// Overall utilization across all sheets
    pub overall_utilization: f64,
    /// IDs of items that couldn't be placed on any sheet (span across bin boundary)
    pub unplaced_item_ids: Vec<usize>,
}

/// Single bin (sheet) result
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BinResult {
    /// Bin index (0-based)
    pub bin_index: usize,
    /// Sheet width used (mm) - how much of the sheet width is actually occupied
    pub width_used: f64,
    /// Sheet height (fixed, from config)
    pub height: f64,
    /// Max sheet width (from config)
    pub max_width: f64,
    /// Items placed on this bin
    pub placed_items: Vec<BinPlacement>,
    /// Utilization of this specific sheet (item_area / sheet_area)
    pub utilization: f64,
    /// SVG visualization of this bin (generated separately)
    pub svg_string: Option<String>,
}

/// Item placement within a bin
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BinPlacement {
    pub item_id: usize,
    pub x: f64,
    pub y: f64,
    pub rotation_degrees: f64,
    /// Original x position in the strip (before splitting)
    pub original_strip_x: f64,
}

/// Item info needed for multi-bin splitting
pub struct ItemPlacementInfo {
    pub item_id: usize,
    pub x: f64,
    pub y: f64,
    pub rotation_degrees: f64,
    /// Bounding box width of the item (after rotation)
    pub bbox_width: f64,
    /// Bounding box height of the item (after rotation)
    pub bbox_height: f64,
    /// Actual area of the item shape
    pub area: f64,
}

/// Split a strip packing result into multiple bins (sheets)
///
/// Takes the placements from a single long strip and distributes them
/// across multiple fixed-size sheets.
///
/// # Algorithm
/// 1. Sort placements by x position (left to right along strip)
/// 2. Assign each item to a bin based on which bin its LEFT edge falls into
/// 3. If an item SPANS two bins (right edge exceeds bin boundary),
///    it's flagged as unplaced (needs re-nesting or manual handling)
/// 4. Adjust x coordinates: subtract bin_index * max_sheet_width
/// 5. Calculate utilization for each bin using actual item areas
pub fn split_strip_into_bins(
    placements: &[ItemPlacementInfo],
    strip_height: f64,
    config: &MultiBinConfig,
) -> MultiBinResult {
    if placements.is_empty() {
        return MultiBinResult {
            bins: vec![],
            total_sheets: 0,
            overall_utilization: 0.0,
            unplaced_item_ids: vec![],
        };
    }

    let max_width = config.max_sheet_width;
    let mut bin_items: Vec<Vec<(BinPlacement, f64)>> = Vec::new(); // (placement, item_area)
    let mut unplaced: Vec<usize> = Vec::new();

    // Sort placements by x position for predictable bin assignment
    let mut sorted_placements: Vec<&ItemPlacementInfo> = placements.iter().collect();
    sorted_placements.sort_by(|a, b| a.x.partial_cmp(&b.x).unwrap_or(std::cmp::Ordering::Equal));

    for item in sorted_placements {
        // Determine which bin this item's left edge belongs to
        let bin_index = if item.x < 0.0 { 0 } else { (item.x / max_width).floor() as usize };

        // Check if item fits entirely within this bin
        let bin_start_x = bin_index as f64 * max_width;
        let item_right_edge = item.x + item.bbox_width;
        let bin_end_x = bin_start_x + max_width;

        if item_right_edge > bin_end_x + config.spacing {
            // Item spans across bin boundary - mark as unplaced
            info!(
                "Item {} spans bin boundary (x={:.1}, width={:.1}, bin_end={:.1}), marking as unplaced",
                item.item_id, item.x, item.bbox_width, bin_end_x
            );
            unplaced.push(item.item_id);
            continue;
        }

        // Ensure bins vector is large enough
        while bin_items.len() <= bin_index {
            bin_items.push(Vec::new());
        }

        // Adjust x coordinate relative to this bin
        let local_x = item.x - bin_start_x;

        bin_items[bin_index].push((
            BinPlacement {
                item_id: item.item_id,
                x: local_x,
                y: item.y,
                rotation_degrees: item.rotation_degrees,
                original_strip_x: item.x,
            },
            item.area,
        ));
    }

    // Build bin results with utilization
    let sheet_area = max_width * strip_height;
    let mut total_item_area = 0.0;

    let bin_results: Vec<BinResult> = bin_items
        .into_iter()
        .enumerate()
        .filter(|(_, items)| !items.is_empty())
        .map(|(idx, items)| {
            // Calculate actual width used
            let width_used = items
                .iter()
                .map(|(p, _)| p.x + config.spacing) // approximate max x
                .fold(0.0f64, f64::max);

            // Sum actual item areas for this bin
            let bin_item_area: f64 = items.iter().map(|(_, area)| area).sum();
            total_item_area += bin_item_area;

            let utilization = if sheet_area > 0.0 {
                bin_item_area / sheet_area
            } else {
                0.0
            };

            let placed_items: Vec<BinPlacement> = items.into_iter().map(|(p, _)| p).collect();

            BinResult {
                bin_index: idx,
                width_used,
                height: strip_height,
                max_width,
                placed_items,
                utilization,
                svg_string: None,
            }
        })
        .collect();

    let total_sheets = bin_results.len();
    let total_sheet_area = total_sheets as f64 * sheet_area;
    let overall_utilization = if total_sheet_area > 0.0 {
        total_item_area / total_sheet_area
    } else {
        0.0
    };

    info!(
        "Multi-bin split: {} sheets, {:.1}% overall utilization, {} unplaced items",
        total_sheets,
        overall_utilization * 100.0,
        unplaced.len()
    );

    MultiBinResult {
        bins: bin_results,
        total_sheets,
        overall_utilization,
        unplaced_item_ids: unplaced,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_empty_placements() {
        let config = MultiBinConfig {
            max_sheet_width: 2440.0,
            max_sheet_height: 1220.0,
            spacing: 5.0,
        };
        let result = split_strip_into_bins(&[], 1220.0, &config);
        assert_eq!(result.total_sheets, 0);
        assert!(result.bins.is_empty());
        assert!(result.unplaced_item_ids.is_empty());
    }

    #[test]
    fn test_single_bin_fits() {
        let config = MultiBinConfig {
            max_sheet_width: 2440.0,
            max_sheet_height: 1220.0,
            spacing: 5.0,
        };
        let placements = vec![
            ItemPlacementInfo {
                item_id: 0,
                x: 10.0,
                y: 10.0,
                rotation_degrees: 0.0,
                bbox_width: 200.0,
                bbox_height: 150.0,
                area: 30000.0,
            },
            ItemPlacementInfo {
                item_id: 1,
                x: 250.0,
                y: 10.0,
                rotation_degrees: 0.0,
                bbox_width: 300.0,
                bbox_height: 200.0,
                area: 60000.0,
            },
        ];
        let result = split_strip_into_bins(&placements, 1220.0, &config);
        assert_eq!(result.total_sheets, 1);
        assert_eq!(result.bins[0].placed_items.len(), 2);
        assert!(result.unplaced_item_ids.is_empty());
    }

    #[test]
    fn test_two_bins_needed() {
        let config = MultiBinConfig {
            max_sheet_width: 1000.0,
            max_sheet_height: 500.0,
            spacing: 5.0,
        };
        let placements = vec![
            ItemPlacementInfo {
                item_id: 0,
                x: 100.0,
                y: 50.0,
                rotation_degrees: 0.0,
                bbox_width: 200.0,
                bbox_height: 200.0,
                area: 40000.0,
            },
            ItemPlacementInfo {
                item_id: 1,
                x: 1200.0,
                y: 50.0,
                rotation_degrees: 0.0,
                bbox_width: 200.0,
                bbox_height: 200.0,
                area: 40000.0,
            },
        ];
        let result = split_strip_into_bins(&placements, 500.0, &config);
        assert_eq!(result.total_sheets, 2);
        assert_eq!(result.bins[0].placed_items.len(), 1);
        assert_eq!(result.bins[1].placed_items.len(), 1);
        // Second bin item should have local x = 1200 - 1000 = 200
        assert!((result.bins[1].placed_items[0].x - 200.0).abs() < 0.1);
    }

    #[test]
    fn test_item_spanning_boundary_is_unplaced() {
        let config = MultiBinConfig {
            max_sheet_width: 1000.0,
            max_sheet_height: 500.0,
            spacing: 5.0,
        };
        let placements = vec![
            ItemPlacementInfo {
                item_id: 0,
                x: 900.0, // Left edge at 900, right edge at 1200 -> spans boundary
                y: 50.0,
                rotation_degrees: 0.0,
                bbox_width: 300.0,
                bbox_height: 200.0,
                area: 60000.0,
            },
        ];
        let result = split_strip_into_bins(&placements, 500.0, &config);
        assert_eq!(result.total_sheets, 0); // no bins because only item was unplaced
        assert_eq!(result.unplaced_item_ids.len(), 1);
        assert_eq!(result.unplaced_item_ids[0], 0);
    }
}
