//! Nesting Engine Orchestrator (`sparrow` v0.3 + `jagua-rs` v2.0 + Phase 4 Hybrid Engine)
//!
//! Coordinates:
//! - Phase 1: `jagua-rs` v2.0 normalization, smart `"auto"` rotation, tech-table clearances
//! - Phase 2: Iterative True Multi-Sheet Bin Packing (0 boundary-dropped items + per-sheet SVGs)
//! - Phase 3: Two-Stage Recursive Part-in-Hole Nesting (`hole_nester`)
//! - Phase 4: Hybrid Multi-Heuristic Rectilinear / Co-Edge Packer (`rect_packer`) +
//!            Collision-Free Pairwise Polygon Clustering (`pair_cluster`)

pub mod assorted_sheets;
pub mod hole_nester;
pub mod json_compat;
pub mod lattice_packer;
mod multi_bin;
mod nesting;
pub mod pair_cluster;
pub mod rect_packer;
mod serializer;
mod terminator;

pub use assorted_sheets::{has_assorted_sheets, run_assorted_multi_sheet};
pub use hole_nester::{pre_nest_parts_in_holes, HoleChildPlacement, HoleNestingPlan};
pub use multi_bin::{
    finalize_multi_bin_metrics, split_strip_into_bins, BinPlacement, BinResult, ItemPlacementInfo,
    MultiBinConfig, MultiBinResult, SheetSpec,
};
pub use nesting::{run_nesting, run_nesting_v2_json, NestingConfig, NestingResult, OptimizationMode};
pub use pair_cluster::{analyze_and_pair_items, build_sparrow_paired_json, BatchClassification, PairClusterSpec};
pub use rect_packer::{
    compute_shared_cut_length_mm, is_better_nesting_output, pack_rectilinear_multi_sheet,
    pack_rectilinear_strip,
};
pub use serializer::{NestingOutput, PlacedItem};
pub use terminator::NativeTerminator;

use anyhow::Result;
use json_compat::{normalize_sparrow_json_v2, rebuild_json_v2_with_demands, NormalizedInput};
use log::info;
use sparrow::util::listener::DummySolListener;
use std::collections::HashMap;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, serde::Deserialize)]
pub struct NestingInput {
    pub json_input: String,
    pub time_limit: Option<u64>,
    pub seed: Option<u64>,
    pub use_early_termination: Option<bool>,
    pub n_workers: Option<usize>,
    pub mode: Option<String>,
    pub multi_bin: Option<MultiBinConfig>,
    #[serde(default)]
    pub part_spacing: Option<f64>,
    #[serde(default)]
    pub sheet_margin: Option<f64>,
    #[serde(default)]
    pub rotation_mode: Option<String>,
    /// Enable Phase 3 Part-in-Hole pre-nesting (default: true)
    #[serde(default)]
    pub enable_part_in_hole: Option<bool>,
    /// Enable Phase 4 Hybrid Rectilinear / Guillotine & Co-Edge Router (default: true)
    #[serde(default)]
    pub enable_hybrid_rect: Option<bool>,
    /// Enable Phase 4 Pairwise Concave / Symmetric Polygon Pre-Pairing (default: true)
    #[serde(default)]
    pub enable_pre_pairing: Option<bool>,
    /// Opt-in Phase 3 Selective Zero-Gap Common-Line Cutting (default: false)
    #[serde(default)]
    pub enable_common_line: Option<bool>,
    /// Optional kerf gap (mm) between adjacent common-line edges when enabled (default: 0.0)
    #[serde(default)]
    pub common_line_kerf_mm: Option<f64>,
}

const MAX_NESTING_JSON_BYTES: usize = 20 * 1024 * 1024;
const MAX_NESTING_WORKERS: usize = 16;
const MAX_NESTING_TIME_LIMIT_SECS: u64 = 600;

pub fn clamp_nesting_bounds(
    json_len: usize,
    requested_time_limit: Option<u64>,
    requested_workers: Option<usize>,
) -> Result<(u64, usize), String> {
    if json_len == 0 || json_len > MAX_NESTING_JSON_BYTES {
        return Err(format!(
            "Nesting JSON input size out of allowed bounds (1 byte .. {} MB)",
            MAX_NESTING_JSON_BYTES / (1024 * 1024)
        ));
    }
    let clamped_time = requested_time_limit
        .unwrap_or(300)
        .clamp(1, MAX_NESTING_TIME_LIMIT_SECS);
    let clamped_workers = requested_workers
        .unwrap_or(1)
        .clamp(1, MAX_NESTING_WORKERS);
    Ok((clamped_time, clamped_workers))
}

pub fn run_nesting_engine(input: NestingInput) -> Result<NestingOutput, String> {
    let (total_time_secs, n_workers) = clamp_nesting_bounds(
        input.json_input.len(),
        input.time_limit,
        input.n_workers,
    )?;

    let _ = init_logger();
    let total_start = Instant::now();

    let mode = match input.mode.as_deref() {
        Some("production") => OptimizationMode::Production,
        _ => OptimizationMode::Quick,
    };

    let config = NestingConfig {
        time_limit: Some(total_time_secs),
        seed: input.seed,
        use_early_termination: input.use_early_termination.unwrap_or(false),
        n_workers,
        mode,
        part_spacing: input.part_spacing,
        sheet_margin: input.sheet_margin,
        rotation_mode: input.rotation_mode.clone(),
    };

    // Step 1: Normalize JSON & extract hole rings / outer rings
    let norm = normalize_sparrow_json_v2(
        &input.json_input,
        config.part_spacing,
        config.sheet_margin,
        config.rotation_mode.as_deref(),
    )
    .map_err(|e| format!("JSON normalization failed: {:#}", e))?;

    // Step 2 (Phase 3): Pre-nest small parts inside large interior holes
    let use_part_in_hole = input.enable_part_in_hole.unwrap_or(true);
    let hole_plan = if use_part_in_hole && !norm.holes_by_id.is_empty() {
        pre_nest_parts_in_holes(
            &norm.json_v2,
            &norm.holes_by_id,
            &norm.hole_areas_by_id,
            &norm.demands_by_id,
            norm.effective_separation as f32,
        )
        .map_err(|e| format!("Part-in-hole pre-nesting failed: {:#}", e))?
    } else {
        HoleNestingPlan {
            placements: Vec::new(),
            remaining_demands: norm.demands_by_id.clone(),
        }
    };

    let main_sheet_json_v2 = rebuild_json_v2_with_demands(&norm.json_v2, &hole_plan.remaining_demands)
        .map_err(|e| format!("Failed to rebuild post-hole JSON: {:#}", e))?;

    // Step 3 (Phase 5): If heterogeneous sheet inventory (`multi_bin.sheets`) is provided,
    // route directly into the Assorted Multi-Size Sheets & Remnant-First orchestrator.
    let use_hybrid_rect = input.enable_hybrid_rect.unwrap_or(true);
    let use_pre_pairing = input.enable_pre_pairing.unwrap_or(true);
    let enable_common_line = input.enable_common_line.unwrap_or(false);
    let common_line_kerf_mm = input.common_line_kerf_mm.unwrap_or(0.0).max(0.0);

    if let Some(ref mb_cfg) = input.multi_bin {
        if has_assorted_sheets(mb_cfg) {
            return run_assorted_multi_sheet(
                &norm,
                &main_sheet_json_v2,
                &hole_plan,
                &config,
                mb_cfg,
                use_hybrid_rect,
                use_pre_pairing,
                enable_common_line,
                common_line_kerf_mm,
                Duration::from_secs(total_time_secs),
                total_start,
            );
        }
    }

    // Step 3B (Phase 4 & Phase 2 Lattice): Classify remaining contours, discover collision-free
    // PairClusters, route orthogonal batches through `rect_packer`, and route high-multiplicity
    // concave / angled batches through `lattice_packer`.

    let mut rect_candidate: Option<NestingOutput> = None;
    let mut lattice_candidate: Option<NestingOutput> = None;
    if hole_plan.remaining_demands.values().any(|&q| q > 0) {
        let active_items: Vec<(u64, usize)> = hole_plan
            .remaining_demands
            .iter()
            .filter(|(_, &q)| q > 0)
            .map(|(&id, &q)| (id, q))
            .collect();
        let skip_rect_pre_pair = active_items.len() == 1
            && active_items[0].1 >= lattice_packer::MIN_LATTICE_DEMAND
            && norm
                .outer_by_id
                .get(&active_items[0].0)
                .is_some_and(|ring| {
                    let pts: Vec<(f64, f64)> =
                        ring.iter().map(|&(x, y)| (x as f64, y as f64)).collect();
                    !json_compat::is_quasi_orthogonal(&pts)
                });

        if let Ok(cls) = analyze_and_pair_items(
            &main_sheet_json_v2,
            &norm.outer_by_id,
            &norm.hole_areas_by_id,
            &hole_plan.remaining_demands,
            norm.effective_separation as f32,
            use_pre_pairing && !skip_rect_pre_pair,
        ) {
            if use_hybrid_rect
                && (cls.ortho_area_ratio >= 0.85 || cls.quasi_ortho_area_ratio >= 0.85)
                && cls.effective_bbox_fill >= 0.85
            {
                rect_candidate = if let Some(ref mb_cfg) = input.multi_bin {
                    pack_rectilinear_multi_sheet(
                        &hole_plan.remaining_demands,
                        &cls,
                        &norm.outer_by_id,
                        &norm.demands_by_id,
                        &hole_plan.placements,
                        norm.original_strip_height,
                        norm.effective_separation,
                        config.sheet_margin,
                        mb_cfg,
                        enable_common_line,
                        common_line_kerf_mm,
                        total_start,
                    )
                } else {
                    pack_rectilinear_strip(
                        &hole_plan.remaining_demands,
                        &cls,
                        &norm.outer_by_id,
                        &norm.demands_by_id,
                        &hole_plan.placements,
                        norm.original_strip_height,
                        norm.effective_separation,
                        config.sheet_margin,
                        enable_common_line,
                        common_line_kerf_mm,
                        total_start,
                    )
                };

                // Fast-path return for strictly orthogonal batches OR verified opt-in Common-Line!
                if let Some(rect_out) = rect_candidate.take() {
                    let co_edge_fast_return = enable_common_line
                        && rect_out.common_line_enabled == Some(true)
                        && rect_out.unplaced_item_ids.is_empty()
                        && rect_out
                            .multi_bin_result
                            .as_ref()
                            .is_none_or(|mb| mb.unplaced_item_ids.is_empty())
                        && rect_out.utilization >= 0.80;
                    if co_edge_fast_return
                        || (cls.ortho_area_ratio >= 0.85
                            && (cls.effective_bbox_fill >= 0.92
                                || matches!(config.mode, OptimizationMode::Quick)))
                    {
                        info!(
                            "[HYBRID-ROUTER] Fast Rectilinear + Pre-Pairing solved {} items in {:.4}s (width={:.2}mm, util={:.2}%, co_edge={:.0}mm, common_line={})",
                            rect_out.total_items_placed,
                            rect_out.computation_time_secs,
                            rect_out.strip_width,
                            rect_out.utilization * 100.0,
                            rect_out.shared_cut_length_mm.unwrap_or(0.0),
                            enable_common_line
                        );
                        return Ok(rect_out);
                    }
                    rect_candidate = Some(rect_out);
                }
            } else if let Some(lat_item_id) =
                lattice_packer::qualifies_for_lattice(&hole_plan.remaining_demands, &cls)
            {
                let lat_demand = hole_plan
                    .remaining_demands
                    .get(&lat_item_id)
                    .copied()
                    .unwrap_or(0);
                if let Some(lat_out) = lattice_packer::try_pack_concave_lattice(
                    &main_sheet_json_v2,
                    &hole_plan.remaining_demands,
                    &cls,
                    &norm.outer_by_id,
                    &norm.demands_by_id,
                    &hole_plan.placements,
                    norm.original_strip_height,
                    norm.effective_separation,
                    config.sheet_margin,
                    config.rotation_mode.as_deref(),
                    input.multi_bin.as_ref(),
                    total_start,
                ) {
                    if lattice_packer::should_fast_return_lattice(&lat_out, lat_demand) {
                        return Ok(lat_out);
                    }
                    lattice_candidate = Some(lat_out);
                }
            }
        }
    }

    // Step 4: Irregular Polygon Solver (`sparrow` Single Strip or Phase 2 Iterative Multi-Sheet)
    let remaining_sparrow_budget = Duration::from_secs(total_time_secs)
        .saturating_sub(total_start.elapsed())
        .max(Duration::from_secs(1));
    let sparrow_out = if let Some(ref mb_config) = input.multi_bin {
        run_iterative_multi_sheet(
            &norm,
            &main_sheet_json_v2,
            &hole_plan,
            &config,
            mb_config,
            remaining_sparrow_budget,
            total_start,
        )?
    } else {
        let mut listener = DummySolListener;
        let mut terminator = NativeTerminator::new();

        let result = run_nesting_v2_json(
            &main_sheet_json_v2,
            &config,
            remaining_sparrow_budget,
            &mut listener,
            &mut terminator,
        )
        .map_err(|e| format!("Nesting failed: {:#}", e))?;

        let (mut output, svg_children) = NestingOutput::from_solution_with_holes(
            &result.solution,
            &result.instance,
            result.ext_instance.name.clone(),
            total_start.elapsed(),
            &norm.hole_areas_by_id,
            &norm.outer_by_id,
            &norm.demands_by_id,
            &hole_plan.placements,
            norm.original_strip_height,
            norm.y_margin_offset,
            0.0,
        );

        let shared_cut = compute_shared_cut_length_mm(
            &output.layouts,
            &norm.outer_by_id,
            norm.effective_separation,
        );
        output.solver_used = Some("sparrow".to_string());
        output.shared_cut_length_mm = (shared_cut > 1.0).then_some(shared_cut);
        output.svg_string = Some(generate_svg_with_children(&result, &svg_children));

        info!(
            "Nesting completed: {} items ({} in holes), width={:.2}mm, net_util={:.2}% in {:.2}s",
            output.total_items_placed,
            hole_plan.placements.len(),
            output.strip_width,
            output.utilization * 100.0,
            output.computation_time_secs
        );

        output
    };

    // Competitive Portfolio Selection: never worse than any verified candidate!
    let mut best_out = sparrow_out;
    if let Some(rect_out) = rect_candidate {
        if is_better_nesting_output(&rect_out, &best_out) {
            best_out = rect_out;
        }
    }
    if let Some(lat_out) = lattice_candidate {
        if is_better_nesting_output(&lat_out, &best_out) {
            best_out = lat_out;
        }
    }
    Ok(best_out)
}

/// Phase 2: Iterative True Multi-Sheet Bin Packing
///
/// Packs finite sheets `[0, max_sheet_width]` sequentially without dropping
/// boundary-straddling items: items fitting completely inside the current sheet
/// are locked into `BinResult`, while straddling and overflow items are cleanly
/// re-nested starting at `x = 0` of the next sheet.
fn run_iterative_multi_sheet(
    norm: &NormalizedInput,
    initial_main_json_v2: &str,
    hole_plan: &HoleNestingPlan,
    base_config: &NestingConfig,
    mb_config: &MultiBinConfig,
    total_budget: Duration,
    total_start: Instant,
) -> Result<NestingOutput, String> {
    let max_sheet_width = mb_config.max_sheet_width;
    let usable_sheet_width = (max_sheet_width - 2.0 * norm.x_margin_offset).max(100.0);
    let sheet_area = max_sheet_width * norm.original_strip_height;

    let mut remaining_main_demands = hole_plan.remaining_demands.clone();
    // Track how many copies of each host item have already been locked on previous sheets
    // so `HoleChildPlacement` (`host_copy_idx`) binds to the exact host copy across sheets!
    let mut host_copy_cursor: HashMap<u64, usize> = HashMap::new();

    let mut bins: Vec<BinResult> = Vec::new();
    let mut global_layouts: Vec<PlacedItem> = Vec::new();
    let mut oversized_unplaced: Vec<usize> = Vec::new();
    let mut shared_cut_mm = 0.0_f64;
    let mut sheet_idx: usize = 0;

    while remaining_main_demands.values().any(|&q| q > 0) {
        let current_json = rebuild_json_v2_with_demands(&norm.json_v2, &remaining_main_demands)
            .map_err(|e| format!("Multi-sheet JSON rebuild failed: {:#}", e))?;

        // Estimate remaining sheets from remaining outer area to slice time budget fairly
        let rem_area: f64 = norm
            .outer_by_id
            .iter()
            .map(|(id, ring)| {
                let q = remaining_main_demands.get(id).copied().unwrap_or(0);
                if q == 0 {
                    0.0
                } else {
                    polygon_area_f32(ring) * (q as f64)
                }
            })
            .sum();
        let est_sheets_left = (rem_area / (usable_sheet_width * norm.usable_strip_height * 0.78))
            .ceil()
            .max(1.0);

        let elapsed = total_start.elapsed();
        let rem_budget = total_budget.saturating_sub(elapsed);
        let min_slice = Duration::from_millis(750);
        let sheet_budget = if sheet_idx == 0 && est_sheets_left <= 1.05 {
            total_budget
        } else if sheet_idx == 0 {
            total_budget.mul_f32((1.0 / est_sheets_left as f32).clamp(0.45, 0.75)).max(min_slice)
        } else {
            rem_budget
                .mul_f32((1.0 / est_sheets_left as f32).clamp(0.35, 1.0))
                .max(min_slice)
        };

        let mut iter_cfg = base_config.clone();
        if let Some(s) = base_config.seed {
            iter_cfg.seed = Some(s.wrapping_add(sheet_idx as u64 * 9973));
        }

        let mut listener = DummySolListener;
        let mut terminator = NativeTerminator::new();
        let step_res = if sheet_idx == 0 {
            run_nesting_v2_json(
                initial_main_json_v2,
                &iter_cfg,
                sheet_budget,
                &mut listener,
                &mut terminator,
            )
        } else {
            run_nesting_v2_json(
                &current_json,
                &iter_cfg,
                sheet_budget,
                &mut listener,
                &mut terminator,
            )
        }
        .map_err(|e| format!("Multi-sheet step {} failed: {:#}", sheet_idx, e))?;

        // Extract main items placed on this strip (without hole children yet)
        let (step_out, _) = NestingOutput::from_solution_with_holes(
            &step_res.solution,
            &step_res.instance,
            step_res.ext_instance.name.clone(),
            step_res.computation_time,
            &norm.hole_areas_by_id,
            &norm.outer_by_id,
            &remaining_main_demands,
            &[],
            norm.original_strip_height,
            norm.y_margin_offset,
            norm.x_margin_offset,
        );

        let max_allowed_right = max_sheet_width - norm.x_margin_offset + 1e-3;
        let mut locked_hosts: Vec<PlacedItem> = step_out
            .layouts
            .iter()
            .filter(|p| (p.bbox_x_min + p.bbox_width) <= max_allowed_right)
            .cloned()
            .collect();

        // Safety guard: if NO item fit inside `max_sheet_width`, the leftmost item is physically wider than the sheet
        if locked_hosts.is_empty() {
            if let Some(widest) = step_out
                .layouts
                .iter()
                .min_by(|a, b| a.bbox_x_min.partial_cmp(&b.bbox_x_min).unwrap())
            {
                let bad_id = widest.item_id as u64;
                let bad_qty = remaining_main_demands.remove(&bad_id).unwrap_or(0);
                for _ in 0..bad_qty {
                    oversized_unplaced.push(widest.item_id);
                }
                continue;
            } else {
                break;
            }
        }

        // Sort locked items left-to-right for deterministic copy indexing
        locked_hosts.sort_by(|a, b| a.bbox_x_min.partial_cmp(&b.bbox_x_min).unwrap());

        let mut bin_placements: Vec<BinPlacement> = Vec::new();
        let mut sheet_layouts: Vec<PlacedItem> = Vec::new();
        let mut sheet_net_area = 0.0_f64;
        let mut sheet_width_used = 0.0_f64;
        let mut sheet_svg_items: Vec<(usize, Vec<(f64, f64)>, bool)> = Vec::new();
        let sheet_x_origin = (sheet_idx as f64) * max_sheet_width;

        for mut host_p in locked_hosts {
            let ext_id = host_p.item_id as u64;
            if let Some(rem) = remaining_main_demands.get_mut(&ext_id) {
                *rem = rem.saturating_sub(1);
            }

            let global_copy_idx = {
                let entry = host_copy_cursor.entry(ext_id).or_insert(0);
                let idx = *entry;
                *entry += 1;
                idx
            };

            sheet_width_used = sheet_width_used.max((host_p.bbox_x_min + host_p.bbox_width).min(max_sheet_width));
            sheet_net_area += host_p.net_area;

            // Record polygon for standalone per-sheet SVG
            if let Some(ring) = norm.outer_by_id.get(&ext_id) {
                let local_dt = jagua_rs::geometry::DTransformation::new(
                    (host_p.rotation_degrees as f32).to_radians(),
                    (host_p.position_x as f32, host_p.position_y as f32),
                )
                .with_reflection(host_p.reflected);
                let (pts, _, _, _, _) = hole_nester::transform_ring_and_bbox(ring, &local_dt);
                sheet_svg_items.push((host_p.item_id, pts, false));
            }

            let global_x = sheet_x_origin + host_p.position_x;
            bin_placements.push(BinPlacement {
                item_id: host_p.item_id,
                x: host_p.position_x,
                y: host_p.position_y,
                rotation_degrees: host_p.rotation_degrees,
                original_strip_x: global_x,
                reflected: host_p.reflected,
                ext_transform: true,
                nested_in_hole_of: None,
            });

            let host_local_dt = jagua_rs::geometry::DTransformation::new(
                (host_p.rotation_degrees as f32).to_radians(),
                (host_p.position_x as f32, host_p.position_y as f32),
            )
            .with_reflection(host_p.reflected);

            host_p.position_x = global_x;
            host_p.bbox_x_min += sheet_x_origin;
            sheet_layouts.push(host_p);

            // Attach any Part-in-Hole children belonging to `(ext_id, global_copy_idx)`
            for child in hole_plan
                .placements
                .iter()
                .filter(|hp| hp.host_item_id == ext_id && hp.host_copy_idx == global_copy_idx)
            {
                let child_local_sheet_dt = hole_nester::compose_child_world_transform(
                    &child.local_ext_dtransf,
                    &host_local_dt,
                );
                let empty_ring = Vec::new();
                let c_ring = norm.outer_by_id.get(&child.child_item_id).unwrap_or(&empty_ring);
                let (c_pts, c_bx, c_by, c_bw, c_bh) =
                    hole_nester::transform_ring_and_bbox(c_ring, &child_local_sheet_dt);
                if !c_pts.is_empty() {
                    sheet_svg_items.push((child.child_item_id as usize, c_pts, true));
                }

                let (ctx, cty) = child_local_sheet_dt.translation();
                let local_cx = ctx as f64;
                let local_cy = cty as f64;
                let rot_deg = child_local_sheet_dt.rotation().to_degrees() as f64;
                let refl = child_local_sheet_dt.reflected;

                sheet_net_area += child.child_net_area;

                bin_placements.push(BinPlacement {
                    item_id: child.child_item_id as usize,
                    x: local_cx,
                    y: local_cy,
                    rotation_degrees: rot_deg,
                    original_strip_x: sheet_x_origin + local_cx,
                    reflected: refl,
                    ext_transform: true,
                    nested_in_hole_of: Some(ext_id as usize),
                });

                sheet_layouts.push(PlacedItem {
                    item_id: child.child_item_id as usize,
                    rotation_degrees: rot_deg,
                    position_x: sheet_x_origin + local_cx,
                    position_y: local_cy,
                    reflected: refl,
                    ext_transform: true,
                    nested_in_hole_of: Some(ext_id as usize),
                    bbox_x_min: sheet_x_origin + c_bx,
                    bbox_y_min: c_by,
                    bbox_width: c_bw,
                    bbox_height: c_bh,
                    net_area: child.child_net_area,
                });
            }
        }

        shared_cut_mm += compute_shared_cut_length_mm(
            &sheet_layouts,
            &norm.outer_by_id,
            norm.effective_separation,
        );
        global_layouts.extend(sheet_layouts);

        let raw_rem = (max_sheet_width - sheet_width_used).max(0.0);
        let usable_rem_w = if raw_rem >= multi_bin::DEFAULT_MIN_USABLE_REMNANT_MM {
            raw_rem
        } else {
            0.0
        };
        let sheet_svg = render_custom_sheet_svg_styled(
            max_sheet_width,
            norm.original_strip_height,
            sheet_idx,
            sheet_net_area / sheet_area.max(1.0),
            &sheet_svg_items,
            None,
            false,
            sheet_width_used,
            usable_rem_w,
        );

        bins.push(BinResult {
            bin_index: sheet_idx,
            width_used: sheet_width_used,
            height: norm.original_strip_height,
            max_width: max_sheet_width,
            placed_items: bin_placements,
            utilization: if sheet_area > 0.0 {
                sheet_net_area / sheet_area
            } else {
                0.0
            },
            svg_string: Some(sheet_svg),
            sheet_id: None,
            sheet_label: None,
            is_remnant: false,
            usable_remnant_width: usable_rem_w,
        });

        sheet_idx += 1;
    }

    let mb_result = finalize_multi_bin_metrics(
        bins,
        norm.original_strip_height,
        max_sheet_width,
        oversized_unplaced.clone(),
    );

    let total_strip_width = if mb_result.total_sheets == 0 {
        0.0
    } else {
        ((mb_result.total_sheets - 1) as f64) * max_sheet_width
            + mb_result.bins.last().map(|b| b.width_used).unwrap_or(0.0)
    };

    let total_net_placed: f64 = global_layouts.iter().map(|p| p.net_area).sum();
    let total_strip_area = total_strip_width * norm.original_strip_height;
    let strip_utilization = if total_strip_area > 0.0 {
        total_net_placed / total_strip_area
    } else {
        0.0
    };

    let composite_svg = render_composite_multi_sheet_svg(
        &mb_result,
        norm.original_strip_height,
        &global_layouts,
        &norm.outer_by_id,
    );

    let total_requested: usize = norm.demands_by_id.values().sum();
    let total_placed = global_layouts.len();

    info!(
        "Iterative Multi-Sheet completed: {} sheets (effective={:.2}, remnant={:.0}mm), {}/{} placed, 0 boundary drops in {:.2}s",
        mb_result.total_sheets,
        mb_result.effective_sheets,
        mb_result.usable_remnant_width,
        total_placed,
        total_requested,
        total_start.elapsed().as_secs_f64()
    );

    Ok(NestingOutput {
        instance_name: "multi_sheet_job".to_string(),
        strip_width: total_strip_width,
        strip_height: norm.original_strip_height,
        total_items_placed: total_placed,
        layouts: global_layouts,
        utilization: strip_utilization,
        computation_time_secs: total_start.elapsed().as_secs_f64(),
        status: Some(if oversized_unplaced.is_empty() {
            "complete".to_string()
        } else {
            "partial".to_string()
        }),
        items_requested: Some(total_requested),
        unplaced_item_ids: oversized_unplaced,
        svg_string: Some(composite_svg),
        multi_bin_result: Some(mb_result),
        solver_used: Some("sparrow_multi_sheet".to_string()),
        paired_items_count: None,
        shared_cut_length_mm: (shared_cut_mm > 1.0).then_some(shared_cut_mm),
        common_line_enabled: None,
    })
}

pub(crate) fn polygon_area_f32(ring: &[(f32, f32)]) -> f64 {
    if ring.len() < 3 {
        return 0.0;
    }
    let mut s = 0.0_f64;
    for i in 0..ring.len() {
        let (x1, y1) = (ring[i].0 as f64, ring[i].1 as f64);
        let (x2, y2) = (ring[(i + 1) % ring.len()].0 as f64, ring[(i + 1) % ring.len()].1 as f64);
        s += x1 * y2 - x2 * y1;
    }
    0.5 * s.abs()
}

fn points_to_svg_attr(pts: &[(f64, f64)]) -> String {
    pts.iter()
        .map(|(x, y)| format!("{:.3},{:.3}", x, y))
        .collect::<Vec<_>>()
        .join(" ")
}

pub(crate) fn render_custom_sheet_svg(
    sheet_w: f64,
    sheet_h: f64,
    sheet_idx: usize,
    util: f64,
    items: &[(usize, Vec<(f64, f64)>, bool)],
) -> String {
    render_custom_sheet_svg_styled(sheet_w, sheet_h, sheet_idx, util, items, None, false, 0.0, 0.0)
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn render_custom_sheet_svg_styled(
    sheet_w: f64,
    sheet_h: f64,
    sheet_idx: usize,
    util: f64,
    items: &[(usize, Vec<(f64, f64)>, bool)],
    sheet_label: Option<&str>,
    is_remnant: bool,
    width_used: f64,
    usable_remnant_width: f64,
) -> String {
    let margin = 50.0;
    let stroke_w = (sheet_w.min(sheet_h) * 0.0015).max(0.8);
    let font_sz = (sheet_w.min(sheet_h) * 0.025).max(16.0);

    let mut host_elems = Vec::new();
    let mut child_elems = Vec::new();

    for (item_id, pts, is_hole_child) in items {
        let pts_str = points_to_svg_attr(pts);
        if *is_hole_child {
            child_elems.push(format!(
                r##"<polygon data-item-id="{item_id}" points="{pts_str}" fill="#2e7d32" fill-opacity="0.55" stroke="#1b5e20" stroke-width="{stroke_w:.2}"/>"##
            ));
        } else {
            host_elems.push(format!(
                r##"<polygon data-item-id="{item_id}" points="{pts_str}" fill="#5c6bc0" fill-opacity="0.55" stroke="#1a237e" stroke-width="{stroke_w:.2}"/>"##
            ));
        }
    }

    let child_group = if child_elems.is_empty() {
        String::new()
    } else {
        format!(
            "\n  <g id=\"hole_children\">\n    {}\n  </g>",
            child_elems.join("\n    ")
        )
    };

    let (sheet_fill, sheet_stroke, title_tag) = if is_remnant {
        ("#fff8e1", "#e65100", " [Remnant]")
    } else {
        ("#f8f9fa", "#333", "")
    };

    let custom_name = sheet_label
        .filter(|s| !s.is_empty())
        .map(|s| format!(" ({})", s))
        .unwrap_or_default();

    let remnant_overlay = if usable_remnant_width >= multi_bin::DEFAULT_MIN_USABLE_REMNANT_MM
        && width_used > 0.0
    {
        let rx = width_used.min(sheet_w);
        let rw = usable_remnant_width.min((sheet_w - rx).max(0.0));
        if rw >= multi_bin::DEFAULT_MIN_USABLE_REMNANT_MM {
            format!(
                r##"
  <rect x="{rx:.2}" y="0" width="{rw:.2}" height="{sheet_h}" fill="#e8f5e9" fill-opacity="0.65" stroke="#2e7d32" stroke-dasharray="12 8" stroke-width="{sw:.2}"/>
  <text x="{lx:.1}" y="{ly:.1}" text-anchor="middle" font-family="monospace" font-size="{fs:.1}" fill="#1b5e20" font-weight="600">Remnant {rw:.0}x{sheet_h:.0}</text>"##,
                sw = stroke_w * 1.1,
                lx = rx + rw * 0.5,
                ly = sheet_h * 0.5,
                fs = (font_sz * 0.85).max(14.0),
            )
        } else {
            String::new()
        }
    } else {
        String::new()
    };

    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vx} {vy} {vw} {vh}">
  <text x="0" y="{ty:.1}" font-family="monospace" font-size="{font_sz:.1}" font-weight="600">Sheet {num}{title_tag}{custom_name} | {sheet_w:.0}x{sheet_h:.0}mm | Util: {u:.1}%</text>
  <rect x="0" y="0" width="{sheet_w}" height="{sheet_h}" fill="{sheet_fill}" stroke="{sheet_stroke}" stroke-width="{sw2:.2}"/>{remnant_overlay}
  <g id="items">
    {hosts}
  </g>{child_group}
</svg>"##,
        vx = -margin,
        vy = -(margin + font_sz),
        vw = sheet_w + 2.0 * margin,
        vh = sheet_h + 2.0 * margin + font_sz,
        ty = -0.4 * font_sz,
        num = sheet_idx + 1,
        u = util * 100.0,
        sw2 = stroke_w * 1.5,
        hosts = host_elems.join("\n    "),
    )
}

pub(crate) fn render_composite_multi_sheet_svg(
    mb: &MultiBinResult,
    sheet_h: f64,
    global_layouts: &[PlacedItem],
    outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
) -> String {
    render_composite_multi_sheet_svg_with_gap(mb, sheet_h, global_layouts, outer_by_id, 0.0)
}

pub(crate) fn render_composite_multi_sheet_svg_with_gap(
    mb: &MultiBinResult,
    fallback_sheet_h: f64,
    global_layouts: &[PlacedItem],
    outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
    sheet_gap: f64,
) -> String {
    let max_h = mb
        .bins
        .iter()
        .map(|b| b.height)
        .fold(0.0_f64, f64::max)
        .max(fallback_sheet_h);
    let margin = 60.0;
    let stroke_w = (max_h * 0.0015).max(1.0);
    let font_sz = (max_h * 0.026).max(18.0);

    let mut sheet_rects = Vec::new();
    let mut cursor_x = 0.0_f64;

    for (idx, b) in mb.bins.iter().enumerate() {
        let sx = cursor_x;
        let bw = b.max_width;
        let bh = b.height;
        let (fill, stroke, tag) = if b.is_remnant {
            ("#fff8e1", "#e65100", " [Remnant]")
        } else {
            ("#f8f9fa", "#333", "")
        };

        sheet_rects.push(format!(
            r##"<rect x="{sx:.2}" y="0" width="{bw:.2}" height="{bh:.2}" fill="{fill}" stroke="{stroke}" stroke-width="{sw:.2}"/>
    <text x="{tx:.2}" y="{ty:.1}" font-family="monospace" font-size="{font_sz:.1}" font-weight="600">Sheet {num}{tag} {bw:.0}x{bh:.0} ({u:.1}%)</text>"##,
            sw = stroke_w * 1.6,
            tx = sx + 12.0,
            ty = -0.4 * font_sz,
            num = b.bin_index + 1,
            u = b.utilization * 100.0,
        ));

        // Highlight usable remnant block on any sheet that leaves >= 300mm offcut
        if b.usable_remnant_width >= multi_bin::DEFAULT_MIN_USABLE_REMNANT_MM {
            let rx = sx + b.width_used.min(bw);
            let rw = b.usable_remnant_width.min((bw - b.width_used).max(0.0));
            if rw >= multi_bin::DEFAULT_MIN_USABLE_REMNANT_MM {
                sheet_rects.push(format!(
                    r##"<rect x="{rx:.2}" y="0" width="{rw:.2}" height="{bh:.2}" fill="#e8f5e9" fill-opacity="0.6" stroke="#2e7d32" stroke-dasharray="12 8" stroke-width="{stroke_w:.2}"/>"##
                ));
            }
        }

        cursor_x += bw;
        if idx + 1 < mb.bins.len() {
            cursor_x += sheet_gap;
        }
    }

    let total_w = cursor_x.max(2440.0);

    let mut host_elems = Vec::new();
    let mut child_elems = Vec::new();

    for p in global_layouts {
        let Some(ring) = outer_by_id.get(&(p.item_id as u64)) else {
            continue;
        };
        let dt = jagua_rs::geometry::DTransformation::new(
            (p.rotation_degrees as f32).to_radians(),
            (p.position_x as f32, p.position_y as f32),
        )
        .with_reflection(p.reflected);
        let (pts, _, _, _, _) = hole_nester::transform_ring_and_bbox(ring, &dt);
        let pts_str = points_to_svg_attr(&pts);
        if p.nested_in_hole_of.is_some() {
            child_elems.push(format!(
                r##"<polygon data-item-id="{id}" points="{pts_str}" fill="#2e7d32" fill-opacity="0.55" stroke="#1b5e20" stroke-width="{stroke_w:.2}"/>"##,
                id = p.item_id
            ));
        } else {
            host_elems.push(format!(
                r##"<polygon data-item-id="{id}" points="{pts_str}" fill="#5c6bc0" fill-opacity="0.55" stroke="#1a237e" stroke-width="{stroke_w:.2}"/>"##,
                id = p.item_id
            ));
        }
    }

    let child_group = if child_elems.is_empty() {
        String::new()
    } else {
        format!(
            "\n  <g id=\"hole_children\">\n    {}\n  </g>",
            child_elems.join("\n    ")
        )
    };

    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vx} {vy} {vw} {vh}">
  <g id="sheets">
    {sheets}
  </g>
  <g id="items">
    {hosts}
  </g>{child_group}
</svg>"##,
        vx = -margin,
        vy = -(margin + font_sz),
        vw = total_w + 2.0 * margin,
        vh = max_h + 2.0 * margin + font_sz,
        sheets = sheet_rects.join("\n    "),
        hosts = host_elems.join("\n    "),
    )
}

fn init_logger() -> Result<(), log::SetLoggerError> {
    use std::sync::Once;
    static INIT: Once = Once::new();
    let mut result = Ok(());
    INIT.call_once(|| {
        result = fern::Dispatch::new()
            .format(|out, message, record| {
                out.finish(format_args!(
                    "[{}][{}] {}",
                    record.level(),
                    record.target(),
                    message
                ))
            })
            .level(log::LevelFilter::Info)
            .chain(std::io::stdout())
            .apply();
    });
    result
}

pub fn generate_svg(result: &NestingResult) -> String {
    generate_svg_with_children(result, &[])
}

pub fn generate_svg_with_children(
    result: &NestingResult,
    svg_children: &[(usize, Vec<(f64, f64)>)],
) -> String {
    use jagua_rs::io::svg::s_layout_to_svg;
    use sparrow::consts::DRAW_OPTIONS;

    let svg = s_layout_to_svg(result.solution.layout_snapshot(), 0, DRAW_OPTIONS, "");
    let mut svg_str = expand_svg_viewbox(&svg.to_string(), 50.0);

    if !svg_children.is_empty() {
        let stroke_w = (result.instance.base_strip.fixed_height as f64 * 0.0015).max(0.8);
        let polys: Vec<String> = svg_children
            .iter()
            .map(|(id, pts)| {
                format!(
                    r##"<polygon data-item-id="{id}" points="{}" fill="#2e7d32" fill-opacity="0.55" stroke="#1b5e20" stroke-width="{stroke_w:.2}"/>"##,
                    points_to_svg_attr(pts)
                )
            })
            .collect();
        let group = format!(
            "\n<g id=\"hole_children\">\n  {}\n</g>\n",
            polys.join("\n  ")
        );
        if let Some(idx) = svg_str.rfind("</svg>") {
            svg_str.insert_str(idx, &group);
        }
    }

    svg_str
}

fn expand_svg_viewbox(svg: &str, margin: f64) -> String {
    use regex::Regex;
    let viewbox_re = Regex::new(r#"viewBox="([^"]+)""#).unwrap();

    if let Some(caps) = viewbox_re.captures(svg) {
        let viewbox_str = &caps[1];
        let parts: Vec<&str> = viewbox_str.split_whitespace().collect();
        if parts.len() == 4 {
            if let (Ok(min_x), Ok(min_y), Ok(width), Ok(height)) = (
                parts[0].parse::<f64>(),
                parts[1].parse::<f64>(),
                parts[2].parse::<f64>(),
                parts[3].parse::<f64>(),
            ) {
                let new_viewbox = format!(
                    "viewBox=\"{} {} {} {}\"",
                    min_x - margin,
                    min_y - margin,
                    width + 2.0 * margin,
                    height + 2.0 * margin
                );
                return viewbox_re.replace(svg, new_viewbox.as_str()).to_string();
            }
        }
    }
    svg.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iterative_multi_sheet_produces_zero_boundary_unplaced_items() {
        let fixture = std::fs::read_to_string("tests/fixtures/nesting/case3_multi_sheet_enclosure.json")
            .expect("case3 fixture should exist");
        let out = run_nesting_engine(NestingInput {
            json_input: fixture,
            time_limit: Some(2),
            seed: Some(42),
            use_early_termination: Some(true),
            n_workers: Some(2),
            mode: Some("quick".to_string()),
            multi_bin: Some(MultiBinConfig {
                max_sheet_width: 2440.0,
                max_sheet_height: 1220.0,
                spacing: 5.0,
                sheets: None,
                allow_standard_fallback: None,
            }),
            part_spacing: Some(3.0),
            sheet_margin: None,
            rotation_mode: Some("auto".to_string()),
            enable_part_in_hole: Some(true),
            enable_hybrid_rect: Some(true),
            enable_pre_pairing: Some(true),
            enable_common_line: Some(false),
            common_line_kerf_mm: Some(0.0),
        })
        .expect("iterative multi-sheet should succeed");

        assert_eq!(out.total_items_placed, 26);
        assert!(out.unplaced_item_ids.is_empty());
        assert_eq!(out.solver_used.as_deref(), Some("hybrid_rectilinear"));
        assert_eq!(out.paired_items_count, Some(12));
        let mb = out.multi_bin_result.expect("multi_bin_result present");
        assert!(mb.unplaced_item_ids.is_empty(), "zero boundary drops!");
        assert!(mb.total_sheets >= 2);
        assert!(mb.bins.iter().all(|b| b.svg_string.is_some()));
    }

    #[test]
    fn sparrow_iterative_multi_sheet_fallback_also_has_zero_drops() {
        let fixture = std::fs::read_to_string("tests/fixtures/nesting/case3_multi_sheet_enclosure.json")
            .expect("case3 fixture should exist");
        let out = run_nesting_engine(NestingInput {
            json_input: fixture,
            time_limit: Some(1),
            seed: Some(42),
            use_early_termination: Some(true),
            n_workers: Some(2),
            mode: Some("quick".to_string()),
            multi_bin: Some(MultiBinConfig {
                max_sheet_width: 2440.0,
                max_sheet_height: 1220.0,
                spacing: 5.0,
                sheets: None,
                allow_standard_fallback: None,
            }),
            part_spacing: Some(3.0),
            sheet_margin: None,
            rotation_mode: Some("auto".to_string()),
            enable_part_in_hole: Some(true),
            enable_hybrid_rect: Some(false),
            enable_pre_pairing: Some(false),
            enable_common_line: Some(false),
            common_line_kerf_mm: Some(0.0),
        })
        .expect("sparrow iterative multi-sheet should succeed");

        assert_eq!(out.total_items_placed, 26);
        let mb = out.multi_bin_result.expect("multi_bin_result present");
        assert!(mb.unplaced_item_ids.is_empty());
        assert_eq!(out.solver_used.as_deref(), Some("sparrow_multi_sheet"));
    }

    #[test]
    fn nesting_resource_bounds_clamp_workers_time_and_reject_oversized_json() {
        assert_eq!(clamp_nesting_bounds(128, Some(0), Some(0)).unwrap(), (1, 1));
        assert_eq!(
            clamp_nesting_bounds(128, Some(99_999), Some(1024)).unwrap(),
            (600, 16)
        );
        assert!(clamp_nesting_bounds(0, Some(10), Some(2)).is_err());
        assert!(clamp_nesting_bounds(20 * 1024 * 1024 + 1, Some(10), Some(2)).is_err());
    }

    #[test]
    fn desktop_engine_solves_benchmark1_310pcs_above_85pct_with_24_holes_and_zero_mirror() {
        use serde_json::json;

        let sample_arc = |cx: f64, cy: f64, r: f64, s: f64, e: f64, n: usize| -> Vec<[f64; 2]> {
            (0..=n)
                .map(|i| {
                    let a = s + (e - s) * (i as f64 / n as f64);
                    [cx + r * a.cos(), cy + r * a.sin()]
                })
                .collect()
        };
        let circle = |cx: f64, cy: f64, r: f64| -> Vec<[f64; 2]> {
            (0..32)
                .map(|k| {
                    let a = (k as f64 / 32.0) * std::f64::consts::TAU;
                    [cx + r * a.cos(), cy + r * a.sin()]
                })
                .collect()
        };
        let rect = |w: f64, h: f64| -> Vec<[f64; 2]> { vec![[0.0, 0.0], [w, 0.0], [w, h], [0.0, h]] };

        let mut abc008 = vec![[0.0, 0.0]];
        abc008.extend(sample_arc(56.0, 14.0, 14.0, -std::f64::consts::FRAC_PI_2, 0.0, 8));
        abc008.extend(sample_arc(56.0, 118.0, 14.0, 0.0, std::f64::consts::FRAC_PI_2, 8));
        abc008.push([0.0, 132.0]);

        let mut abc010 = vec![[0.0, 0.0]];
        abc010.extend(sample_arc(
            30.0,
            30.0,
            30.0,
            -std::f64::consts::FRAC_PI_2,
            std::f64::consts::FRAC_PI_2,
            20,
        ));
        abc010.push([0.0, 60.0]);

        let items = json!([
            { "id": 0, "demand": 4, "shape": { "type": "polygon", "data": { "outer": rect(300.0, 300.0), "inner": [circle(25.0,25.0,7.0), circle(275.0,25.0,7.0), circle(275.0,275.0,7.0), circle(25.0,275.0,7.0)] } } },
            { "id": 1, "demand": 8, "shape": { "type": "polygon", "data": { "outer": rect(250.0, 150.0), "inner": [circle(25.0,25.0,6.0), circle(125.0,25.0,6.0), circle(225.0,25.0,6.0), circle(25.0,125.0,6.0), circle(125.0,125.0,6.0), circle(225.0,125.0,6.0)] } } },
            { "id": 2, "demand": 8, "shape": { "type": "polygon", "data": { "outer": rect(160.0, 180.0), "inner": [circle(20.0,20.0,6.0), circle(140.0,20.0,6.0), circle(140.0,160.0,6.0), circle(20.0,160.0,6.0)] } } },
            { "id": 3, "demand": 2, "shape": { "type": "simple_polygon", "data": rect(160.0, 180.0) } },
            { "id": 4, "demand": 2, "shape": { "type": "polygon", "data": { "outer": rect(150.0, 150.0), "inner": [circle(20.0,20.0,6.0), circle(130.0,20.0,6.0), circle(130.0,130.0,6.0), circle(20.0,130.0,6.0)] } } },
            { "id": 5, "demand": 24, "shape": { "type": "polygon", "data": { "outer": [[20.0,0.0],[150.0,0.0],[150.0,150.0],[20.0,150.0],[0.0,130.0],[0.0,20.0]], "inner": [circle(75.0,75.0,48.0)] } } },
            { "id": 6, "demand": 12, "shape": { "type": "polygon", "data": { "outer": rect(35.0, 400.0), "inner": [circle(17.5,40.0,5.0), circle(17.5,120.0,5.0), circle(17.5,200.0,5.0), circle(17.5,280.0,5.0), circle(17.5,360.0,5.0)] } } },
            { "id": 7, "demand": 48, "shape": { "type": "simple_polygon", "data": abc008 } },
            { "id": 8, "demand": 60, "shape": { "type": "simple_polygon", "data": [[8.0,0.0],[34.0,0.0],[34.0,132.0],[8.0,132.0],[0.0,124.0],[0.0,8.0]] } },
            { "id": 9, "demand": 16, "shape": { "type": "polygon", "data": { "outer": abc010, "inner": [circle(30.0,30.0,15.0)] } } },
            { "id": 10, "demand": 18, "shape": { "type": "simple_polygon", "data": [[0.0,0.0],[100.0,0.0],[0.0,60.0]] } },
            { "id": 11, "demand": 8, "shape": { "type": "polygon", "data": { "outer": rect(50.0, 50.0), "inner": [circle(18.0,25.0,7.0)] } } },
            { "id": 12, "demand": 100, "shape": { "type": "simple_polygon", "data": [[0.0,0.0],[35.0,0.0],[35.0,30.0],[27.0,30.0],[27.0,15.0],[15.0,15.0],[15.0,25.0],[8.0,30.0],[0.0,22.0]] } }
        ]);

        let raw_json = json!({
            "name": "desktop_benchmark1_310pcs",
            "strip_height": 1510.0,
            "items": items
        })
        .to_string();

        let out = run_nesting_engine(NestingInput {
            json_input: raw_json,
            time_limit: Some(3),
            seed: Some(42),
            use_early_termination: Some(true),
            n_workers: Some(2),
            mode: Some("quick".to_string()),
            multi_bin: Some(MultiBinConfig {
                max_sheet_width: 3000.0,
                max_sheet_height: 1510.0,
                spacing: 2.0,
                sheets: None,
                allow_standard_fallback: None,
            }),
            part_spacing: Some(2.0),
            sheet_margin: None,
            rotation_mode: Some("auto".to_string()),
            enable_part_in_hole: Some(true),
            enable_hybrid_rect: Some(true),
            enable_pre_pairing: Some(true),
            enable_common_line: Some(false),
            common_line_kerf_mm: Some(0.0),
        })
        .expect("Desktop Benchmark 1 should succeed");

        assert_eq!(out.total_items_placed, 310);
        assert!(out.unplaced_item_ids.is_empty());
        assert!(out.layouts.iter().all(|p| !p.reflected));
        assert_eq!(out.common_line_enabled, None);
        let hole_children = out.layouts.iter().filter(|p| p.nested_in_hole_of.is_some()).count();
        assert_eq!(hole_children, 24);
        assert_eq!(out.paired_items_count, Some(18));
        assert!(out.shared_cut_length_mm.unwrap_or(0.0) > 20_000.0);
        let mb = out.multi_bin_result.expect("multi_bin_result present");
        assert_eq!(mb.total_sheets, 1);
        assert!(
            out.utilization >= 0.85,
            "Desktop Benchmark 1 strip utilization must be >= 85%, got {:.2}%",
            out.utilization * 100.0
        );
        // Bounds safety on 3000x1510 sheet
        for p in &out.layouts {
            assert!(p.bbox_x_min >= -0.05 && p.bbox_x_min + p.bbox_width <= 3000.05);
            assert!(p.bbox_y_min >= -0.05 && p.bbox_y_min + p.bbox_height <= 1510.05);
        }

        // Phase 3 verification: opt-in selective common-line (`enable_common_line = true`)
        let raw_json_co = json!({
            "name": "desktop_benchmark1_310pcs_coedge",
            "strip_height": 1510.0,
            "items": items
        })
        .to_string();
        let out_co = run_nesting_engine(NestingInput {
            json_input: raw_json_co,
            time_limit: Some(3),
            seed: Some(42),
            use_early_termination: Some(true),
            n_workers: Some(2),
            mode: Some("quick".to_string()),
            multi_bin: Some(MultiBinConfig {
                max_sheet_width: 3000.0,
                max_sheet_height: 1510.0,
                spacing: 2.0,
                sheets: None,
                allow_standard_fallback: None,
            }),
            part_spacing: Some(2.0),
            sheet_margin: None,
            rotation_mode: Some("auto".to_string()),
            enable_part_in_hole: Some(true),
            enable_hybrid_rect: Some(true),
            enable_pre_pairing: Some(true),
            enable_common_line: Some(true),
            common_line_kerf_mm: Some(0.0),
        })
        .expect("Desktop Benchmark 1 Co-Edge should succeed");

        assert_eq!(out_co.total_items_placed, 310);
        assert!(out_co.unplaced_item_ids.is_empty());
        assert_eq!(out_co.common_line_enabled, Some(true));
        assert!(out_co.layouts.iter().all(|p| !p.reflected));
        assert_eq!(
            out_co.layouts.iter().filter(|p| p.nested_in_hole_of.is_some()).count(),
            24
        );
        assert!(
            out_co.utilization >= 0.89,
            "Desktop Benchmark 1 Co-Edge utilization must be >= 89%, got {:.2}% (strip_w={:.2}mm)",
            out_co.utilization * 100.0,
            out_co.strip_width
        );
        assert!(
            out_co.strip_width < out.strip_width - 15.0,
            "Co-Edge strip_width ({:.2}mm) must improve over standard ({:.2}mm)",
            out_co.strip_width,
            out.strip_width
        );
        assert!(out_co
            .svg_string
            .as_deref()
            .unwrap_or("")
            .contains("id=\"common_line_cuts\""));
    }
}
