//! Phase 5: Assorted Multi-Size Sheets & Remnant Nesting Engine
//!
//! Solves nesting jobs across heterogeneous sheet sizes and leftover remnants
//! (`MultiBinConfig.sheets`) with:
//! - Automatic dimension normalization (`width >= height`) so users can enter
//!   either `W x H` or `H x W` freely.
//! - **Tier 1 (Remnant-First):** Prioritizes burning available remnants (`is_remnant = true`)
//!   whenever utilization reaches `>= 40%` or a remnant finishes all remaining parts.
//! - **Tier 2 (Best-Fit Mixed Stock):** Evaluates distinct finite odd sheets and optional
//!   unlimited standard fallback (`allow_standard_fallback`), selecting the sheet that
//!   minimizes billable waste (when finishing the job) or maximizes net material density
//!   (with a slight tie-break preference to clear finite odd stock first).
//! - Dual-path solver support: ultra-fast `MaxRects` + `PairCluster` probing for orthogonal /
//!   pre-paired batches, and dynamic-height `sparrow` solving for curved / irregular contours.
//! - Exact `Part-in-Hole` propagation and finite-stock exhaustion reporting (`unplaced_item_ids`,
//!   `status = "partial"`).

use super::hole_nester::{self, HoleNestingPlan};
use super::json_compat::{rebuild_json_v2_with_demands_and_height, NormalizedInput};
use super::multi_bin::{
    finalize_multi_bin_metrics, BinPlacement, BinResult, MultiBinConfig,
    DEFAULT_MIN_USABLE_REMNANT_MM,
};
use super::nesting::{run_nesting_v2_json, NestingConfig};
use super::pair_cluster::{analyze_and_pair_items, BatchClassification};
use super::rect_packer::{
    compute_shared_cut_length_mm, detect_shared_cut_segments, inject_common_line_svg_overlay,
    materialize_sheet_placements, pack_single_sheet_rectilinear, SingleSheetRectPack,
};
use super::serializer::{NestingOutput, PlacedItem};
use super::terminator::NativeTerminator;
use jagua_rs::geometry::DTransformation;
use log::info;
use sparrow::util::listener::DummySolListener;
use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

const REMNANT_MIN_ACCEPT_UTIL: f64 = 0.40;
const FINITE_STOCK_DENSITY_BONUS: f64 = 0.02;
pub(crate) const ASSORTED_COMPOSITE_SHEET_GAP_MM: f64 = 80.0;

#[derive(Debug, Clone)]
struct StockSheet {
    id: Option<String>,
    label: String,
    /// Normalized longer dimension (mm)
    width: f64,
    /// Normalized shorter dimension (mm)
    height: f64,
    /// `None` = unlimited supply; `Some(n)` = remaining physical sheets
    remaining_qty: Option<usize>,
    is_remnant: bool,
}

enum CandidateSolution {
    Rect(SingleSheetRectPack),
    Sparrow {
        locked_hosts: Vec<PlacedItem>,
        width_used: f64,
    },
}

struct EvaluatedCandidate {
    pool_idx: usize,
    width: f64,
    height: f64,
    is_finite: bool,
    net_area_placed: f64,
    placed_all_remaining: bool,
    utilization: f64,
    billable_area: f64,
    solution: CandidateSolution,
}

fn build_stock_pool(mb_config: &MultiBinConfig) -> Vec<StockSheet> {
    let mut pool = Vec::new();
    if let Some(specs) = &mb_config.sheets {
        for (idx, spec) in specs.iter().enumerate() {
            if spec.width <= 1.0 || spec.height <= 1.0 {
                continue;
            }
            if matches!(spec.quantity, Some(0)) {
                continue;
            }
            let w = spec.width.max(spec.height);
            let h = spec.width.min(spec.height);
            let default_label = if spec.is_remnant {
                format!("Remnant {:.0}x{:.0}", w, h)
            } else {
                format!("{:.0}x{:.0}", w, h)
            };
            let label = spec
                .label
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned)
                .unwrap_or(default_label);

            pool.push(StockSheet {
                id: spec.id.clone().or_else(|| Some(format!("sheet_{}", idx + 1))),
                label,
                width: w,
                height: h,
                remaining_qty: spec.quantity,
                is_remnant: spec.is_remnant,
            });
        }
    }

    if mb_config.allow_standard_fallback.unwrap_or(false)
        && mb_config.max_sheet_width > 1.0
        && mb_config.max_sheet_height > 1.0
    {
        let std_w = mb_config.max_sheet_width.max(mb_config.max_sheet_height);
        let std_h = mb_config.max_sheet_width.min(mb_config.max_sheet_height);
        let already_has_unlimited_std = pool.iter().any(|s| {
            !s.is_remnant
                && s.remaining_qty.is_none()
                && (s.width - std_w).abs() < 0.5
                && (s.height - std_h).abs() < 0.5
        });
        if !already_has_unlimited_std {
            pool.push(StockSheet {
                id: Some("standard_fallback".to_string()),
                label: format!("Standard {:.0}x{:.0}", std_w, std_h),
                width: std_w,
                height: std_h,
                remaining_qty: None,
                is_remnant: false,
            });
        }
    }

    pool
}

/// Deduplicate available sheets by `(round(w*10), round(h*10), is_remnant, is_finite)`
/// so probing never evaluates identical dimensions twice in the same iteration.
fn distinct_available_candidates(pool: &[StockSheet], only_remnants: bool) -> Vec<usize> {
    let mut seen: HashSet<(i64, i64, bool, bool)> = HashSet::new();
    let mut indices = Vec::new();
    for (idx, s) in pool.iter().enumerate() {
        if s.is_remnant != only_remnants {
            continue;
        }
        if matches!(s.remaining_qty, Some(0)) {
            continue;
        }
        let key = (
            (s.width * 10.0).round() as i64,
            (s.height * 10.0).round() as i64,
            s.is_remnant,
            s.remaining_qty.is_some(),
        );
        if seen.insert(key) {
            indices.push(idx);
        }
    }
    indices
}

fn item_fits_in_sheet_bounds(
    ring: &[(f32, f32)],
    usable_w: f64,
    usable_h: f64,
    rotation_mode: Option<&str>,
) -> bool {
    if ring.len() < 3 {
        return false;
    }
    let angles_deg: &[f64] = match rotation_mode.unwrap_or("auto") {
        "none" | "fixed" => &[0.0],
        "grain_locked" | "grain" => &[0.0, 180.0],
        "orthogonal" | "stepped_90" => &[0.0, 90.0],
        _ => &[0.0, 15.0, 30.0, 45.0, 60.0, 75.0, 90.0],
    };

    for &deg in angles_deg {
        let rad = deg.to_radians();
        let (s, c) = rad.sin_cos();
        let mut min_x = f64::INFINITY;
        let mut max_x = f64::NEG_INFINITY;
        let mut min_y = f64::INFINITY;
        let mut max_y = f64::NEG_INFINITY;
        for &(px, py) in ring {
            let x = px as f64;
            let y = py as f64;
            let rx = x * c - y * s;
            let ry = x * s + y * c;
            min_x = min_x.min(rx);
            max_x = max_x.max(rx);
            min_y = min_y.min(ry);
            max_y = max_y.max(ry);
        }
        let bw = max_x - min_x;
        let bh = max_y - min_y;
        if bw <= usable_w + 1e-3 && bh <= usable_h + 1e-3 {
            return true;
        }
    }
    false
}

#[allow(clippy::too_many_arguments)]
fn evaluate_candidate_sheet(
    pool_idx: usize,
    sheet: &StockSheet,
    remaining_demands: &HashMap<u64, usize>,
    norm: &NormalizedInput,
    rect_cls: Option<&BatchClassification>,
    base_config: &NestingConfig,
    sheet_idx: usize,
    enable_common_line: bool,
    common_line_kerf_mm: f64,
    probe_budget: Duration,
) -> Option<EvaluatedCandidate> {
    let sep = norm.effective_separation.max(0.0);
    let sheet_area = (sheet.width * sheet.height).max(1.0);

    if let Some(cls) = rect_cls {
        let border = sep.max(base_config.sheet_margin.unwrap_or(0.0));
        let pack = pack_single_sheet_rectilinear(
            remaining_demands,
            cls,
            sheet.width,
            sheet.height,
            sep,
            border,
            enable_common_line,
            common_line_kerf_mm,
        )?;
        let raw_rem = (sheet.width - pack.width_used).max(0.0);
        let billable_w = if raw_rem >= DEFAULT_MIN_USABLE_REMNANT_MM {
            pack.width_used.min(sheet.width)
        } else {
            sheet.width
        };
        let billable_area = billable_w * sheet.height;
        let util = pack.net_area_placed / sheet_area;
        return Some(EvaluatedCandidate {
            pool_idx,
            width: sheet.width,
            height: sheet.height,
            is_finite: sheet.remaining_qty.is_some(),
            net_area_placed: pack.net_area_placed,
            placed_all_remaining: pack.placed_all_remaining,
            utilization: util,
            billable_area,
            solution: CandidateSolution::Rect(pack),
        });
    }

    // Irregular polygon path via `sparrow` with dynamic candidate sheet height
    let requested_margin = base_config.sheet_margin.unwrap_or(0.0).max(0.0);
    let extra_margin = (requested_margin - 0.5 * sep).max(0.0);
    let (cand_usable_h, cand_y_off) = if extra_margin > 0.0
        && (sheet.height - 2.0 * extra_margin) > (sep + 20.0)
    {
        (sheet.height - 2.0 * extra_margin, extra_margin)
    } else {
        (sheet.height, 0.0)
    };
    let cand_x_off = extra_margin;
    let cand_usable_w = sheet.width - 2.0 * cand_x_off;
    if cand_usable_w <= sep + 5.0 || cand_usable_h <= sep + 5.0 {
        return None;
    }

    // Pre-filter remaining demands to parts that physically fit inside `(cand_usable_w, cand_usable_h)`
    let mut feasible_demands: HashMap<u64, usize> = HashMap::new();
    let mut total_remaining_count = 0usize;
    for (&id, &qty) in remaining_demands {
        if qty == 0 {
            continue;
        }
        total_remaining_count += qty;
        let fits = norm
            .outer_by_id
            .get(&id)
            .is_some_and(|ring| {
                item_fits_in_sheet_bounds(
                    ring,
                    cand_usable_w - sep,
                    cand_usable_h - sep,
                    base_config.rotation_mode.as_deref(),
                )
            });
        if fits {
            feasible_demands.insert(id, qty);
        }
    }

    if feasible_demands.is_empty() {
        return None;
    }

    let step_json =
        rebuild_json_v2_with_demands_and_height(&norm.json_v2, &feasible_demands, Some(cand_usable_h))
            .ok()?;

    let mut iter_cfg = base_config.clone();
    if let Some(s) = base_config.seed {
        iter_cfg.seed = Some(
            s.wrapping_add((sheet_idx as u64 + 1) * 9973)
                .wrapping_add((pool_idx as u64 + 1) * 313),
        );
    }

    let mut listener = DummySolListener;
    let mut terminator = NativeTerminator::new();
    let step_res =
        run_nesting_v2_json(&step_json, &iter_cfg, probe_budget, &mut listener, &mut terminator)
            .ok()?;

    let (step_out, _) = NestingOutput::from_solution_with_holes(
        &step_res.solution,
        &step_res.instance,
        step_res.ext_instance.name.clone(),
        step_res.computation_time,
        &norm.hole_areas_by_id,
        &norm.outer_by_id,
        &feasible_demands,
        &[],
        sheet.height,
        cand_y_off,
        cand_x_off,
    );

    let max_allowed_right = sheet.width - cand_x_off + 1e-3;
    let mut locked_hosts: Vec<PlacedItem> = step_out
        .layouts
        .into_iter()
        .filter(|p| (p.bbox_x_min + p.bbox_width) <= max_allowed_right)
        .collect();

    if locked_hosts.is_empty() {
        return None;
    }
    locked_hosts.sort_by(|a, b| a.bbox_x_min.total_cmp(&b.bbox_x_min));

    let width_used = locked_hosts
        .iter()
        .map(|p| (p.bbox_x_min + p.bbox_width).min(sheet.width))
        .fold(0.0_f64, f64::max);
    let net_area_placed: f64 = locked_hosts.iter().map(|p| p.net_area).sum();
    let placed_all_remaining = locked_hosts.len() >= total_remaining_count;
    let raw_rem = (sheet.width - width_used).max(0.0);
    let billable_w = if raw_rem >= DEFAULT_MIN_USABLE_REMNANT_MM {
        width_used.min(sheet.width)
    } else {
        sheet.width
    };
    let billable_area = billable_w * sheet.height;
    let util = net_area_placed / sheet_area;

    Some(EvaluatedCandidate {
        pool_idx,
        width: sheet.width,
        height: sheet.height,
        is_finite: sheet.remaining_qty.is_some(),
        net_area_placed,
        placed_all_remaining,
        utilization: util,
        billable_area,
        solution: CandidateSolution::Sparrow {
            locked_hosts,
            width_used,
        },
    })
}

fn pick_best_remnant(
    candidates: Vec<EvaluatedCandidate>,
    require_min_util: bool,
) -> Option<EvaluatedCandidate> {
    let accepted: Vec<EvaluatedCandidate> = candidates
        .into_iter()
        .filter(|c| {
            !require_min_util
                || c.placed_all_remaining
                || c.utilization >= REMNANT_MIN_ACCEPT_UTIL
        })
        .collect();

    if accepted.is_empty() {
        return None;
    }

    let any_finishes = accepted.iter().any(|c| c.placed_all_remaining);
    if any_finishes {
        accepted
            .into_iter()
            .filter(|c| c.placed_all_remaining)
            .min_by(|a, b| {
                a.billable_area
                    .total_cmp(&b.billable_area)
                    .then_with(|| (a.width * a.height).total_cmp(&(b.width * b.height)))
                    .then_with(|| b.utilization.total_cmp(&a.utilization))
            })
    } else {
        accepted.into_iter().max_by(|a, b| {
            a.utilization
                .total_cmp(&b.utilization)
                .then_with(|| a.net_area_placed.total_cmp(&b.net_area_placed))
        })
    }
}

fn pick_best_standard_or_odd(candidates: Vec<EvaluatedCandidate>) -> Option<EvaluatedCandidate> {
    if candidates.is_empty() {
        return None;
    }
    let any_finishes = candidates.iter().any(|c| c.placed_all_remaining);
    if any_finishes {
        candidates
            .into_iter()
            .filter(|c| c.placed_all_remaining)
            .min_by(|a, b| {
                // Allow a 2% billable-area tolerance in favor of clearing finite odd stock first
                let adj_a = if a.is_finite {
                    a.billable_area * 0.98
                } else {
                    a.billable_area
                };
                let adj_b = if b.is_finite {
                    b.billable_area * 0.98
                } else {
                    b.billable_area
                };
                adj_a
                    .total_cmp(&adj_b)
                    .then_with(|| (a.width * a.height).total_cmp(&(b.width * b.height)))
            })
    } else {
        candidates.into_iter().max_by(|a, b| {
            let score_a = a.utilization + if a.is_finite { FINITE_STOCK_DENSITY_BONUS } else { 0.0 };
            let score_b = b.utilization + if b.is_finite { FINITE_STOCK_DENSITY_BONUS } else { 0.0 };
            score_a
                .total_cmp(&score_b)
                .then_with(|| a.net_area_placed.total_cmp(&b.net_area_placed))
        })
    }
}

/// Phase 5 entry point: Pack items across a heterogeneous list of `SheetSpec`s
/// (remnants + finite odd sheets + optional unlimited standard fallback).
#[allow(clippy::too_many_arguments)]
pub fn run_assorted_multi_sheet(
    norm: &NormalizedInput,
    main_sheet_json_v2: &str,
    hole_plan: &HoleNestingPlan,
    base_config: &NestingConfig,
    mb_config: &MultiBinConfig,
    use_hybrid_rect: bool,
    use_pre_pairing: bool,
    enable_common_line: bool,
    common_line_kerf_mm: f64,
    total_budget: Duration,
    total_start: Instant,
) -> Result<NestingOutput, String> {
    let mut stock_pool = build_stock_pool(mb_config);
    let mut remaining_main_demands = hole_plan.remaining_demands.clone();

    // Check whether batch qualifies for fast Hybrid Rectilinear + Pre-Pairing probing
    let rect_cls = if (use_hybrid_rect || use_pre_pairing)
        && remaining_main_demands.values().any(|&q| q > 0)
    {
        analyze_and_pair_items(
            main_sheet_json_v2,
            &norm.outer_by_id,
            &norm.hole_areas_by_id,
            &remaining_main_demands,
            norm.effective_separation as f32,
            use_pre_pairing,
        )
        .ok()
        .filter(|cls| {
            use_hybrid_rect
                && (cls.ortho_area_ratio >= 0.85 || cls.quasi_ortho_area_ratio >= 0.85)
                && cls.effective_bbox_fill >= 0.85
        })
    } else {
        None
    };

    let sep = norm.effective_separation.max(0.0);
    let border = sep.max(base_config.sheet_margin.unwrap_or(0.0));

    let mut host_copy_cursor: HashMap<u64, usize> = HashMap::new();
    let mut bins: Vec<BinResult> = Vec::new();
    let mut global_layouts: Vec<PlacedItem> = Vec::new();
    let mut cumulative_x_origin = 0.0_f64;
    let mut total_paired_items = 0usize;
    let mut shared_cut_mm = 0.0_f64;
    let mut composite_shared_segs: Vec<[f64; 4]> = Vec::new();
    let mut sheet_idx = 0usize;
    let use_co_edge = enable_common_line && rect_cls.is_some();
    let co_edge_gap = common_line_kerf_mm.max(0.0);

    while remaining_main_demands.values().any(|&q| q > 0) {
        let remnant_indices = distinct_available_candidates(&stock_pool, true);
        let non_remnant_indices = distinct_available_candidates(&stock_pool, false);

        if remnant_indices.is_empty() && non_remnant_indices.is_empty() {
            break;
        }

        let rem_budget = total_budget.saturating_sub(total_start.elapsed());
        let total_cands = (remnant_indices.len() + non_remnant_indices.len()).max(1);
        let probe_budget = if rect_cls.is_some() {
            Duration::from_millis(50)
        } else {
            let slice = rem_budget.div_f32((total_cands as f32).max(1.0) * 1.4);
            slice.clamp(Duration::from_millis(450), Duration::from_millis(2500))
        };

        // Tier 1: Evaluate Remnants first
        let mut remnant_evals = Vec::new();
        for &p_idx in &remnant_indices {
            if let Some(eval) = evaluate_candidate_sheet(
                p_idx,
                &stock_pool[p_idx],
                &remaining_main_demands,
                norm,
                rect_cls.as_ref(),
                base_config,
                sheet_idx,
                use_co_edge,
                co_edge_gap,
                probe_budget,
            ) {
                remnant_evals.push(eval);
            }
        }

        let has_non_remnant_stock = !non_remnant_indices.is_empty();
        let chosen = if let Some(best_rem) =
            pick_best_remnant(remnant_evals, has_non_remnant_stock)
        {
            Some(best_rem)
        } else {
            // Tier 2: Evaluate non-remnant sheets (finite odd sheets + optional standard fallback)
            let mut std_evals = Vec::new();
            for &p_idx in &non_remnant_indices {
                if let Some(eval) = evaluate_candidate_sheet(
                    p_idx,
                    &stock_pool[p_idx],
                    &remaining_main_demands,
                    norm,
                    rect_cls.as_ref(),
                    base_config,
                    sheet_idx,
                    use_co_edge,
                    co_edge_gap,
                    probe_budget,
                ) {
                    std_evals.push(eval);
                }
            }

            if let Some(best_std) = pick_best_standard_or_odd(std_evals) {
                Some(best_std)
            } else if !remnant_indices.is_empty() {
                // Last-resort fallback: if no standard sheet could place anything (e.g. non-remnant
                // sheets were smaller than remaining parts or exhausted), retry any remnant even < 40%
                let mut fallback_rems = Vec::new();
                for &p_idx in &remnant_indices {
                    if let Some(eval) = evaluate_candidate_sheet(
                        p_idx,
                        &stock_pool[p_idx],
                        &remaining_main_demands,
                        norm,
                        rect_cls.as_ref(),
                        base_config,
                        sheet_idx,
                        use_co_edge,
                        co_edge_gap,
                        probe_budget,
                    ) {
                        fallback_rems.push(eval);
                    }
                }
                pick_best_remnant(fallback_rems, false)
            } else {
                None
            }
        };

        let Some(winner) = chosen else {
            break;
        };

        // Decrement stock quantity on winning sheet
        let sheet_meta = stock_pool[winner.pool_idx].clone();
        if let Some(ref mut q) = stock_pool[winner.pool_idx].remaining_qty {
            *q = q.saturating_sub(1);
        }

        let sheet_area = (sheet_meta.width * sheet_meta.height).max(1.0);
        let sheet_x_origin = cumulative_x_origin;
        let (sheet_global, bin_placements, svg_items, sheet_net_area, width_used) =
            match winner.solution {
                CandidateSolution::Rect(pack) => {
                    // Decrement remaining demands for placed modules
                    for pm in &pack.bin.placed {
                        let (item_id, count) = pack.modules[pm.module_idx].item_id_and_count();
                        if let Some(rem) = remaining_main_demands.get_mut(&item_id) {
                            *rem = rem.saturating_sub(count);
                        }
                    }
                    total_paired_items += pack.paired_items_placed;

                    let (gl, bp, svg_it, net_a) = materialize_sheet_placements(
                        &pack.bin.placed,
                        &pack.modules,
                        border,
                        border,
                        sheet_x_origin,
                        &norm.outer_by_id,
                        &hole_plan.placements,
                        &mut host_copy_cursor,
                    );
                    (gl, bp, svg_it, net_a, pack.width_used)
                }
                CandidateSolution::Sparrow {
                    locked_hosts,
                    width_used,
                    ..
                } => {
                    let mut bin_placements = Vec::new();
                    let mut sheet_global = Vec::new();
                    let mut svg_items = Vec::new();
                    let mut sheet_net_area = 0.0_f64;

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

                        sheet_net_area += host_p.net_area;

                        let host_local_dt = DTransformation::new(
                            (host_p.rotation_degrees as f32).to_radians(),
                            (host_p.position_x as f32, host_p.position_y as f32),
                        )
                        .with_reflection(host_p.reflected);

                        if let Some(ring) = norm.outer_by_id.get(&ext_id) {
                            let (pts, _, _, _, _) =
                                hole_nester::transform_ring_and_bbox(ring, &host_local_dt);
                            svg_items.push((host_p.item_id, pts, false));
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

                        host_p.position_x = global_x;
                        host_p.bbox_x_min += sheet_x_origin;
                        sheet_global.push(host_p);

                        // Attach Part-in-Hole children belonging to `(ext_id, global_copy_idx)`
                        for child in hole_plan.placements.iter().filter(|hp| {
                            hp.host_item_id == ext_id && hp.host_copy_idx == global_copy_idx
                        }) {
                            let child_local_dt = hole_nester::compose_child_world_transform(
                                &child.local_ext_dtransf,
                                &host_local_dt,
                            );
                            let empty_ring = Vec::new();
                            let c_ring = norm
                                .outer_by_id
                                .get(&child.child_item_id)
                                .unwrap_or(&empty_ring);
                            let (c_pts, c_bx, c_by, c_bw, c_bh) =
                                hole_nester::transform_ring_and_bbox(c_ring, &child_local_dt);
                            if !c_pts.is_empty() {
                                svg_items.push((child.child_item_id as usize, c_pts, true));
                            }

                            let (ctx, cty) = child_local_dt.translation();
                            let local_cx = ctx as f64;
                            let local_cy = cty as f64;
                            let rot_deg = child_local_dt.rotation().to_degrees() as f64;
                            let refl = child_local_dt.reflected;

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

                            sheet_global.push(PlacedItem {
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

                    (
                        sheet_global,
                        bin_placements,
                        svg_items,
                        sheet_net_area,
                        width_used,
                    )
                }
            };

        let sheet_util = sheet_net_area / sheet_area;
        let raw_rem = (sheet_meta.width - width_used).max(0.0);
        let usable_rem_w = if raw_rem >= DEFAULT_MIN_USABLE_REMNANT_MM {
            raw_rem
        } else {
            0.0
        };

        let mut sheet_svg = super::render_custom_sheet_svg_styled(
            sheet_meta.width,
            sheet_meta.height,
            sheet_idx,
            sheet_util,
            &svg_items,
            Some(&sheet_meta.label),
            sheet_meta.is_remnant,
            width_used,
            usable_rem_w,
        );

        let (sheet_shared_mm, sheet_global_segs) = if use_co_edge {
            detect_shared_cut_segments(&sheet_global, &norm.outer_by_id, co_edge_gap + 0.15, 10.0)
        } else {
            (
                compute_shared_cut_length_mm(
                    &sheet_global,
                    &norm.outer_by_id,
                    norm.effective_separation,
                ),
                Vec::new(),
            )
        };
        shared_cut_mm += sheet_shared_mm;
        if use_co_edge && !sheet_global_segs.is_empty() {
            let local_segs: Vec<[f64; 4]> = sheet_global_segs
                .iter()
                .map(|&[x1, y1, x2, y2]| [x1 - sheet_x_origin, y1, x2 - sheet_x_origin, y2])
                .collect();
            sheet_svg = inject_common_line_svg_overlay(
                sheet_svg,
                &local_segs,
                sheet_meta.width.min(sheet_meta.height),
            );
            composite_shared_segs.extend(sheet_global_segs);
        }

        bins.push(BinResult {
            bin_index: sheet_idx,
            width_used,
            height: sheet_meta.height,
            max_width: sheet_meta.width,
            placed_items: bin_placements,
            utilization: sheet_util,
            svg_string: Some(sheet_svg),
            sheet_id: sheet_meta.id,
            sheet_label: Some(sheet_meta.label),
            is_remnant: sheet_meta.is_remnant,
            usable_remnant_width: usable_rem_w,
        });

        global_layouts.extend(sheet_global);
        cumulative_x_origin += sheet_meta.width + ASSORTED_COMPOSITE_SHEET_GAP_MM;
        sheet_idx += 1;
    }

    // Collect any remaining unplaced main items AND any hole children whose host wasn't placed
    let mut unplaced_ids: Vec<usize> = Vec::new();
    let mut sorted_rem_ids: Vec<u64> = remaining_main_demands.keys().copied().collect();
    sorted_rem_ids.sort_unstable();
    for id in sorted_rem_ids {
        let qty = remaining_main_demands.get(&id).copied().unwrap_or(0);
        for _ in 0..qty {
            unplaced_ids.push(id as usize);
        }
    }
    for child in &hole_plan.placements {
        let placed_copies = host_copy_cursor
            .get(&child.host_item_id)
            .copied()
            .unwrap_or(0);
        if child.host_copy_idx >= placed_copies {
            unplaced_ids.push(child.child_item_id as usize);
        }
    }

    let ref_w = mb_config
        .max_sheet_width
        .max(mb_config.max_sheet_height)
        .max(1.0);
    let ref_h = mb_config
        .max_sheet_width
        .min(mb_config.max_sheet_height)
        .max(1.0);
    let mb_result = finalize_multi_bin_metrics(bins, ref_h, ref_w, unplaced_ids.clone());

    let max_sheet_h = mb_result
        .bins
        .iter()
        .map(|b| b.height)
        .fold(0.0_f64, f64::max)
        .max(ref_h);
    let total_billable_area = mb_result.remnant_area_mm2 + mb_result.standard_area_mm2;
    let total_net_placed: f64 = global_layouts.iter().map(|p| p.net_area).sum();
    let effective_strip_width = if max_sheet_h > 0.0 {
        total_billable_area / max_sheet_h
    } else {
        0.0
    };
    let strip_util = if total_billable_area > 0.0 {
        total_net_placed / total_billable_area
    } else {
        0.0
    };

    let composite_svg = super::render_composite_multi_sheet_svg_with_gap(
        &mb_result,
        max_sheet_h,
        &global_layouts,
        &norm.outer_by_id,
        ASSORTED_COMPOSITE_SHEET_GAP_MM,
    );

    let total_requested: usize = norm.demands_by_id.values().sum();
    let total_placed = global_layouts.len();

    let solver_name = if rect_cls.is_some() {
        "assorted_rectilinear"
    } else {
        "assorted_sparrow"
    };

    info!(
        "[ASSORTED-SHEETS] {} sheets ({} remnants, effective={:.2}, remnant_offcut={:.0}x{:.0}mm), {}/{} placed ({} unplaced) via {} in {:.3}s",
        mb_result.total_sheets,
        mb_result.remnant_sheets_used,
        mb_result.effective_sheets,
        mb_result.usable_remnant_width,
        mb_result.usable_remnant_height,
        total_placed,
        total_requested,
        unplaced_ids.len(),
        solver_name,
        total_start.elapsed().as_secs_f64()
    );

    Ok(NestingOutput {
        instance_name: "assorted_multi_sheet_job".to_string(),
        strip_width: effective_strip_width,
        strip_height: max_sheet_h,
        total_items_placed: total_placed,
        layouts: global_layouts,
        utilization: strip_util,
        computation_time_secs: total_start.elapsed().as_secs_f64(),
        status: Some(if unplaced_ids.is_empty() {
            "complete".to_string()
        } else {
            "partial".to_string()
        }),
        items_requested: Some(total_requested),
        unplaced_item_ids: unplaced_ids,
        svg_string: Some(if use_co_edge && !composite_shared_segs.is_empty() {
            inject_common_line_svg_overlay(composite_svg, &composite_shared_segs, max_sheet_h)
        } else {
            composite_svg
        }),
        multi_bin_result: Some(mb_result),
        solver_used: Some(solver_name.to_string()),
        paired_items_count: (total_paired_items > 0).then_some(total_paired_items),
        shared_cut_length_mm: (shared_cut_mm > 1.0).then_some(shared_cut_mm),
        common_line_enabled: use_co_edge.then_some(true),
    })
}

/// Helper to check whether `MultiBinConfig` requests assorted sheet mode.
pub fn has_assorted_sheets(mb_config: &MultiBinConfig) -> bool {
    mb_config
        .sheets
        .as_ref()
        .is_some_and(|list| !list.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::nesting_engine::{run_nesting_engine, NestingInput, SheetSpec};
    use serde_json::json;

    fn rect_item_json(id: u64, w: f64, h: f64, demand: usize) -> serde_json::Value {
        json!({
            "id": id,
            "demand": demand,
            "allowed_orientations": [0.0, 90.0, 180.0, 270.0],
            "shape": {
                "type": "simple_polygon",
                "data": [[0.0, 0.0], [w, 0.0], [w, h], [0.0, h]]
            }
        })
    }

    #[test]
    fn remnant_first_burns_leftover_before_standard_sheet() {
        // 8 panels of 400x400mm:
        // Remnant 920x1220 fits 2x2 = 4 panels (util ~57% >= 40%),
        // Standard 2440x1220 receives remaining 4 panels with large usable offcut!
        let doc = json!({
            "name": "remnant_first_case",
            "strip_height": 1220.0,
            "items": [rect_item_json(1, 400.0, 400.0, 8)]
        })
        .to_string();

        let out = run_nesting_engine(NestingInput {
            json_input: doc,
            time_limit: Some(2),
            seed: Some(42),
            use_early_termination: Some(true),
            n_workers: Some(1),
            mode: Some("quick".to_string()),
            multi_bin: Some(MultiBinConfig {
                max_sheet_width: 2440.0,
                max_sheet_height: 1220.0,
                spacing: 4.0,
                sheets: Some(vec![
                    // Intentionally pass height > width (920 x 1220) to verify auto-normalization!
                    SheetSpec {
                        id: Some("rem-1".to_string()),
                        label: Some("De-xe kho".to_string()),
                        width: 920.0,
                        height: 1220.0,
                        quantity: Some(1),
                        is_remnant: true,
                    },
                ]),
                allow_standard_fallback: Some(true),
            }),
            part_spacing: Some(4.0),
            sheet_margin: Some(5.0),
            rotation_mode: Some("auto".to_string()),
            enable_part_in_hole: Some(true),
            enable_hybrid_rect: Some(true),
            enable_pre_pairing: Some(true),
            enable_common_line: Some(false),
            common_line_kerf_mm: Some(0.0),
        })
        .expect("assorted nesting should succeed");

        assert_eq!(out.total_items_placed, 8);
        assert!(out.unplaced_item_ids.is_empty());
        assert_eq!(out.status.as_deref(), Some("complete"));

        let mb = out.multi_bin_result.expect("multi_bin_result present");
        assert_eq!(mb.total_sheets, 2);
        assert_eq!(mb.remnant_sheets_used, 1);
        assert!(mb.bins[0].is_remnant, "First sheet must be the remnant!");
        assert!(!mb.bins[1].is_remnant, "Second sheet must be standard fallback!");
        assert!((mb.bins[0].max_width - 1220.0).abs() < 1e-3);
        assert!((mb.bins[0].height - 920.0).abs() < 1e-3);
        assert!(mb.remnant_area_mm2 > 0.0);
        assert!(mb.standard_area_mm2 > 0.0);
        assert!(mb.usable_remnant_width >= 300.0);
        assert!(mb.bins[0].svg_string.as_deref().unwrap_or("").contains("Remnant"));
    }

    #[test]
    fn best_fit_selects_1500mm_sheet_over_1220mm_for_730mm_panels() {
        // 8 panels of 730x730mm:
        // On 1220x2440 only 1 row fits (3 panels -> ~54% density).
        // On 1500x3000 2 rows fit (8 panels -> ~95% density on 1 single sheet!).
        let doc = json!({
            "name": "best_fit_730",
            "strip_height": 1220.0,
            "items": [rect_item_json(10, 730.0, 730.0, 8)]
        })
        .to_string();

        let out = run_nesting_engine(NestingInput {
            json_input: doc,
            time_limit: Some(2),
            seed: Some(42),
            use_early_termination: Some(true),
            n_workers: Some(1),
            mode: Some("quick".to_string()),
            multi_bin: Some(MultiBinConfig {
                max_sheet_width: 2440.0,
                max_sheet_height: 1220.0,
                spacing: 4.0,
                sheets: Some(vec![
                    SheetSpec {
                        id: Some("std-1220".to_string()),
                        label: Some("1220x2440".to_string()),
                        width: 2440.0,
                        height: 1220.0,
                        quantity: None,
                        is_remnant: false,
                    },
                    SheetSpec {
                        id: Some("std-1500".to_string()),
                        label: Some("1500x3000".to_string()),
                        width: 3000.0,
                        height: 1500.0,
                        quantity: None,
                        is_remnant: false,
                    },
                ]),
                allow_standard_fallback: Some(false),
            }),
            part_spacing: Some(4.0),
            sheet_margin: Some(5.0),
            rotation_mode: Some("auto".to_string()),
            enable_part_in_hole: Some(true),
            enable_hybrid_rect: Some(true),
            enable_pre_pairing: Some(true),
            enable_common_line: Some(false),
            common_line_kerf_mm: Some(0.0),
        })
        .expect("best-fit nesting should succeed");

        assert_eq!(out.total_items_placed, 8);
        let mb = out.multi_bin_result.expect("multi_bin_result present");
        assert_eq!(mb.total_sheets, 1, "All 8 panels fit on a single 1500x3000 sheet!");
        assert_eq!(mb.bins[0].sheet_id.as_deref(), Some("std-1500"));
        assert!((mb.bins[0].height - 1500.0).abs() < 1e-3);
        assert!(mb.bins[0].utilization > 0.90);
    }

    #[test]
    fn finite_stock_without_fallback_reports_partial_unplaced_items() {
        // 10 panels of 500x500mm, but only ONE 1100x1100mm odd sheet available and fallback = false.
        // Only 4 panels can physically fit -> 6 must be reported in `unplaced_item_ids` with status "partial".
        let doc = json!({
            "name": "finite_stock_cap",
            "strip_height": 1220.0,
            "items": [rect_item_json(5, 500.0, 500.0, 10)]
        })
        .to_string();

        let out = run_nesting_engine(NestingInput {
            json_input: doc,
            time_limit: Some(2),
            seed: Some(42),
            use_early_termination: Some(true),
            n_workers: Some(1),
            mode: Some("quick".to_string()),
            multi_bin: Some(MultiBinConfig {
                max_sheet_width: 2440.0,
                max_sheet_height: 1220.0,
                spacing: 4.0,
                sheets: Some(vec![SheetSpec {
                    id: Some("odd-1".to_string()),
                    label: Some("Odd 1100x1100".to_string()),
                    width: 1100.0,
                    height: 1100.0,
                    quantity: Some(1),
                    is_remnant: false,
                }]),
                allow_standard_fallback: Some(false),
            }),
            part_spacing: Some(4.0),
            sheet_margin: Some(5.0),
            rotation_mode: Some("auto".to_string()),
            enable_part_in_hole: Some(true),
            enable_hybrid_rect: Some(true),
            enable_pre_pairing: Some(true),
            enable_common_line: Some(false),
            common_line_kerf_mm: Some(0.0),
        })
        .expect("finite stock check should succeed cleanly");

        assert_eq!(out.total_items_placed, 4);
        assert_eq!(out.unplaced_item_ids.len(), 6);
        assert!(out.unplaced_item_ids.iter().all(|&id| id == 5));
        assert_eq!(out.status.as_deref(), Some("partial"));
        let mb = out.multi_bin_result.expect("multi_bin_result present");
        assert_eq!(mb.total_sheets, 1);
        assert_eq!(mb.unplaced_item_ids.len(), 6);
    }

    #[test]
    fn irregular_polygon_assorted_sheets_with_part_in_hole() {
        // Flange with big 240x240mm central hole + small 80x80mm washers + angled triangles
        // Forces `sparrow` irregular path across a 900x1000 remnant + standard 1220x2440 fallback.
        let doc = json!({
            "name": "irregular_assorted_holes",
            "strip_height": 1220.0,
            "items": [
                {
                    "id": 1,
                    "demand": 4,
                    "shape": {
                        "type": "polygon",
                        "data": {
                            "outer": [[0.0, 0.0], [360.0, 0.0], [360.0, 360.0], [0.0, 360.0]],
                            "inner": [[[60.0, 60.0], [60.0, 300.0], [300.0, 300.0], [300.0, 60.0]]]
                        }
                    }
                },
                {
                    "id": 2,
                    "demand": 4,
                    "shape": {
                        "type": "simple_polygon",
                        "data": [[0.0, 0.0], [80.0, 0.0], [80.0, 80.0], [0.0, 80.0]]
                    }
                },
                {
                    "id": 3,
                    "demand": 4,
                    "shape": {
                        "type": "simple_polygon",
                        "data": [[0.0, 0.0], [280.0, 0.0], [140.0, 240.0]]
                    }
                }
            ]
        })
        .to_string();

        let out = run_nesting_engine(NestingInput {
            json_input: doc,
            time_limit: Some(3),
            seed: Some(42),
            use_early_termination: Some(true),
            n_workers: Some(2),
            mode: Some("quick".to_string()),
            multi_bin: Some(MultiBinConfig {
                max_sheet_width: 2440.0,
                max_sheet_height: 1220.0,
                spacing: 4.0,
                sheets: Some(vec![SheetSpec {
                    id: Some("rem-irreg".to_string()),
                    label: Some("Remnant 1000x850".to_string()),
                    width: 1000.0,
                    height: 850.0,
                    quantity: Some(1),
                    is_remnant: true,
                }]),
                allow_standard_fallback: Some(true),
            }),
            part_spacing: Some(4.0),
            sheet_margin: Some(5.0),
            rotation_mode: Some("auto".to_string()),
            enable_part_in_hole: Some(true),
            enable_hybrid_rect: Some(true),
            enable_pre_pairing: Some(true),
            enable_common_line: Some(false),
            common_line_kerf_mm: Some(0.0),
        })
        .expect("irregular assorted nesting should succeed");

        assert_eq!(out.total_items_placed, 12);
        assert!(out.unplaced_item_ids.is_empty());
        assert_eq!(out.solver_used.as_deref(), Some("assorted_sparrow"));
        let nested_in_hole = out
            .layouts
            .iter()
            .filter(|p| p.nested_in_hole_of == Some(1))
            .count();
        assert_eq!(nested_in_hole, 4, "All 4 washers should nest inside flange holes");
        let mb = out.multi_bin_result.expect("multi_bin_result present");
        assert!(mb.remnant_sheets_used >= 1, "Remnant should be consumed first");
        assert!(mb.bins.iter().all(|b| b.svg_string.is_some()));
    }
}
