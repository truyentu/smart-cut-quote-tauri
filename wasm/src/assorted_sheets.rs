//! Phase 5: Assorted Multi-Size Sheets & Remnant-First Nesting Engine (WASM)
//!
//! Synchronized with Desktop `src-tauri/src/nesting_engine/assorted_sheets.rs`.
//! Solves nesting jobs across heterogeneous sheet sizes and leftover remnants
//! (`MultiBinConfig.sheets`) with:
//! - Automatic dimension normalization (`width >= height`) so users can enter
//!   either `W x H` or `H x W` freely (e.g., `500 x 920` -> `920 x 500`).
//! - **Tier 1 (Remnant-First):** Prioritizes burning available remnants (`is_remnant = true`)
//!   whenever utilization reaches `>= 40%` or a remnant finishes all remaining parts.
//! - **Tier 2 (Best-Fit Mixed Stock):** Evaluates distinct finite odd sheets and optional
//!   unlimited standard fallback (`allow_standard_fallback`), selecting the sheet that
//!   minimizes billable waste (when finishing the job) or maximizes net material density
//!   (with a slight tie-break preference to clear finite odd stock first).
//! - Dual-path solver support: ultra-fast `MaxRects` + `PairCluster` probing for orthogonal /
//!   quasi-orthogonal / pre-paired batches, and dynamic-height `sparrow` solving for curved /
//!   irregular contours.
//! - Exact `Part-in-Hole` propagation and finite-stock exhaustion reporting (`unplaced_item_ids`).

use crate::nesting::{
    compose_child_world_transform, finalize_multi_bin_metrics, rebuild_demands_and_height_json,
    render_composite_multi_sheet_svg_with_gap, render_custom_sheet_svg_styled, run_sparrow_probe,
    transform_ring_and_bbox, BinPlacement, BinResult, HoleChild, MultiBinConfig, NestingConfig,
    NestingResult, Placement, WasmNorm, MIN_USABLE_REMNANT_MM,
};
use crate::pair_cluster::{analyze_and_pair_items, BatchClassification};
use crate::rect_packer::{
    compute_shared_cut_length_mm, detect_shared_cut_segments, inject_common_line_svg_overlay,
    materialize_sheet_placements, pack_single_sheet_rectilinear, SingleSheetRectPack,
};
use jagua_rs::geometry::DTransformation;
use jagua_rs::Instant;
use std::collections::{HashMap, HashSet};
use std::time::Duration;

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
        locked_hosts: Vec<Placement>,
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
    norm: &WasmNorm,
    rect_cls: Option<&BatchClassification>,
    base_config: &NestingConfig,
    sheet_idx: usize,
    enable_common_line: bool,
    common_line_kerf_mm: f64,
    probe_budget: Duration,
) -> Option<EvaluatedCandidate> {
    let sep = norm.sep.max(0.0);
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
        let billable_w = if raw_rem >= MIN_USABLE_REMNANT_MM {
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
        let fits = norm.outer_by_id.get(&id).is_some_and(|ring| {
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
        rebuild_demands_and_height_json(&norm.json_v2, &feasible_demands, Some(cand_usable_h))
            .ok()?;

    let mut iter_cfg = base_config.clone();
    if let Some(s) = base_config.seed {
        iter_cfg.seed = Some(
            s.wrapping_add((sheet_idx as u64 + 1) * 9973)
                .wrapping_add((pool_idx as u64 + 1) * 313),
        );
    }

    let probed_layouts = run_sparrow_probe(
        &step_json,
        &iter_cfg,
        probe_budget,
        &norm.hole_areas,
        cand_y_off,
        cand_x_off,
    )
    .ok()?;

    let max_allowed_right = sheet.width - cand_x_off + 1e-3;
    let mut locked_hosts: Vec<Placement> = probed_layouts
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
    let billable_w = if raw_rem >= MIN_USABLE_REMNANT_MM {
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
pub(crate) fn run_assorted_multi_sheet(
    norm: &WasmNorm,
    main_sheet_json_v2: &str,
    hole_children: &[HoleChild],
    initial_main_demands: &HashMap<u64, usize>,
    base_config: &NestingConfig,
    mb_config: &MultiBinConfig,
    use_hybrid_rect: bool,
    use_pre_pairing: bool,
    enable_common_line: bool,
    common_line_kerf_mm: f64,
    total_budget: Duration,
    total_start: Instant,
) -> Result<NestingResult, String> {
    let mut stock_pool = build_stock_pool(mb_config);
    let mut remaining_main_demands = initial_main_demands.clone();

    let rect_cls = if (use_hybrid_rect || use_pre_pairing)
        && remaining_main_demands.values().any(|&q| q > 0)
    {
        analyze_and_pair_items(
            main_sheet_json_v2,
            &norm.outer_by_id,
            &norm.hole_areas,
            &remaining_main_demands,
            norm.sep as f32,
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

    let sep = norm.sep.max(0.0);
    let border = sep.max(base_config.sheet_margin.unwrap_or(0.0));

    let mut host_copy_cursor: HashMap<u64, usize> = HashMap::new();
    let mut bins: Vec<BinResult> = Vec::new();
    let mut global_layouts: Vec<Placement> = Vec::new();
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
        let chosen = if let Some(best_rem) = pick_best_remnant(remnant_evals, has_non_remnant_stock)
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
                // Last-resort fallback: retry any remnant even < 40% if no non-remnant fit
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
                        hole_children,
                        &mut host_copy_cursor,
                    );
                    (gl, bp, svg_it, net_a, pack.width_used)
                }
                CandidateSolution::Sparrow {
                    locked_hosts,
                    width_used,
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
                            (host_p.rotation as f32).to_radians(),
                            (host_p.x as f32, host_p.y as f32),
                        )
                        .with_reflection(host_p.reflected);

                        if let Some(ring) = norm.outer_by_id.get(&ext_id) {
                            let (pts, _, _, _, _) =
                                transform_ring_and_bbox(ring, &host_local_dt);
                            svg_items.push((host_p.item_id, pts, false));
                        }

                        let global_x = sheet_x_origin + host_p.x;
                        bin_placements.push(BinPlacement {
                            item_id: host_p.item_id,
                            x: host_p.x,
                            y: host_p.y,
                            rotation: host_p.rotation,
                            original_strip_x: global_x,
                            reflected: host_p.reflected,
                            ext_transform: true,
                            nested_in_hole_of: None,
                        });

                        host_p.x = global_x;
                        host_p.bbox_x_min += sheet_x_origin;
                        sheet_global.push(host_p);

                        for child in hole_children.iter().filter(|hp| {
                            hp.host_id == ext_id && hp.host_copy_idx == global_copy_idx
                        }) {
                            let child_local_dt = compose_child_world_transform(
                                &child.local_ext_dt,
                                &host_local_dt,
                            );
                            let empty_ring = Vec::new();
                            let c_ring = norm
                                .outer_by_id
                                .get(&child.child_id)
                                .unwrap_or(&empty_ring);
                            let (c_pts, c_bx, _, c_bw, _) =
                                transform_ring_and_bbox(c_ring, &child_local_dt);
                            if !c_pts.is_empty() {
                                svg_items.push((child.child_id as usize, c_pts, true));
                            }

                            let (ctx, cty) = child_local_dt.translation();
                            let local_cx = ctx as f64;
                            let local_cy = cty as f64;
                            let rot_deg = child_local_dt.rotation().to_degrees() as f64;
                            let refl = child_local_dt.reflected;

                            sheet_net_area += child.child_net_area;

                            bin_placements.push(BinPlacement {
                                item_id: child.child_id as usize,
                                x: local_cx,
                                y: local_cy,
                                rotation: rot_deg,
                                original_strip_x: sheet_x_origin + local_cx,
                                reflected: refl,
                                ext_transform: true,
                                nested_in_hole_of: Some(ext_id as usize),
                            });

                            sheet_global.push(Placement {
                                item_id: child.child_id as usize,
                                x: sheet_x_origin + local_cx,
                                y: local_cy,
                                rotation: rot_deg,
                                reflected: refl,
                                ext_transform: true,
                                nested_in_hole_of: Some(ext_id as usize),
                                bbox_x_min: sheet_x_origin + c_bx,
                                bbox_width: c_bw,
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
        let usable_rem_w = if raw_rem >= MIN_USABLE_REMNANT_MM {
            raw_rem
        } else {
            0.0
        };

        let mut sheet_svg = render_custom_sheet_svg_styled(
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
                compute_shared_cut_length_mm(&sheet_global, &norm.outer_by_id, norm.sep),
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
    for child in hole_children {
        let placed_copies = host_copy_cursor
            .get(&child.host_id)
            .copied()
            .unwrap_or(0);
        if child.host_copy_idx >= placed_copies {
            unplaced_ids.push(child.child_id as usize);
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
    let mb_result = finalize_multi_bin_metrics(bins, ref_h, ref_w, unplaced_ids);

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
    // Note: WASM top-level `NestingResult.utilization` is percentage (0..100);
    // `wasmOutputMapper.ts` divides by 100 to match Desktop's 0..1 ratio.
    let strip_util_pct = if total_billable_area > 0.0 {
        (total_net_placed / total_billable_area) * 100.0
    } else {
        0.0
    };

    let mut composite_svg = render_composite_multi_sheet_svg_with_gap(
        &mb_result,
        max_sheet_h,
        &global_layouts,
        &norm.outer_by_id,
        ASSORTED_COMPOSITE_SHEET_GAP_MM,
    );
    if use_co_edge && !composite_shared_segs.is_empty() {
        composite_svg =
            inject_common_line_svg_overlay(composite_svg, &composite_shared_segs, max_sheet_h);
    }

    let solver_name = if rect_cls.is_some() {
        "assorted_rectilinear"
    } else {
        "assorted_sparrow"
    };

    Ok(NestingResult {
        svg: composite_svg,
        utilization: strip_util_pct,
        strip_width: effective_strip_width,
        strip_height: max_sheet_h,
        placements: global_layouts,
        computation_time_secs: total_start.elapsed().as_secs_f64(),
        multi_bin_result: Some(mb_result),
        solver_used: Some(solver_name.to_string()),
        paired_items_count: (total_paired_items > 0).then_some(total_paired_items),
        shared_cut_length_mm: (shared_cut_mm > 1.0).then_some(shared_cut_mm),
        common_line_enabled: use_co_edge.then_some(true),
    })
}

/// Helper to check whether `MultiBinConfig` requests assorted sheet mode.
pub(crate) fn has_assorted_sheets(mb_config: &MultiBinConfig) -> bool {
    mb_config
        .sheets
        .as_ref()
        .is_some_and(|list| !list.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::nesting::{run_nesting_core, OptimizationMode, SheetSpec};
    use serde_json::json;

    fn filleted_bracket_polygon(w: f64, h: f64, r: f64) -> Vec<[f64; 2]> {
        let mut pts = vec![[0.0, 0.0], [w, 0.0], [w, h], [r, h]];
        let steps = 12usize;
        for i in 1..steps {
            let t = i as f64 / steps as f64;
            let ang = std::f64::consts::FRAC_PI_2 + t * std::f64::consts::FRAC_PI_2;
            pts.push([r + r * ang.cos(), (h - r) + r * ang.sin()]);
        }
        pts.push([0.0, h - r]);
        pts
    }

    #[test]
    fn remnant_500x920_is_used_first_before_standard_1510x2440_fallback() {
        let outer = filleted_bracket_polygon(180.0, 399.0, 76.0);
        let input = json!({
            "name": "user_remnant_500x920_case",
            "strip_height": 1510.0,
            "items": [{
                "id": 0,
                "demand": 15,
                "shape": { "type": "simple_polygon", "data": outer }
            }]
        })
        .to_string();

        let cfg = NestingConfig {
            time_limit: Some(10),
            seed: Some(42),
            use_early_termination: true,
            n_workers: 1,
            mode: Some(OptimizationMode::Quick),
            part_spacing: Some(5.0),
            sheet_margin: Some(10.0),
            rotation_mode: Some("auto".to_string()),
            multi_bin: Some(MultiBinConfig {
                max_sheet_width: 2440.0,
                max_sheet_height: 1510.0,
                sheets: Some(vec![SheetSpec {
                    id: Some("rem_1".to_string()),
                    label: None,
                    width: 500.0,
                    height: 920.0,
                    quantity: Some(1),
                    is_remnant: true,
                }]),
                allow_standard_fallback: Some(true),
            }),
            ..Default::default()
        };

        let res = run_nesting_core(&input, &cfg).expect("assorted nesting must succeed");
        let mb = res.multi_bin_result.expect("multi_bin_result present");

        assert_eq!(res.solver_used.as_deref(), Some("assorted_rectilinear"));
        assert_eq!(res.placements.len(), 15, "all 15 parts must be placed");
        assert!(mb.unplaced_item_ids.is_empty());
        assert_eq!(mb.total_sheets, 2, "expected 1 remnant + 1 standard sheet");
        assert_eq!(mb.remnant_sheets_used, 1);

        // Sheet 1 must be the normalized 920x500 remnant sheet with >= 4 parts
        let s0 = &mb.bins[0];
        assert!(s0.is_remnant, "Sheet 1 must be the remnant");
        assert!((s0.max_width - 920.0).abs() < 1e-3);
        assert!((s0.height - 500.0).abs() < 1e-3);
        assert!(
            s0.placed_items.len() >= 4,
            "Expected >= 4 brackets on 920x500 remnant, got {}",
            s0.placed_items.len()
        );

        // Sheet 2 must be the 2440x1510 standard fallback sheet with the remaining parts
        let s1 = &mb.bins[1];
        assert!(!s1.is_remnant);
        assert!((s1.max_width - 2440.0).abs() < 1e-3);
        assert!((s1.height - 1510.0).abs() < 1e-3);
        assert_eq!(s0.placed_items.len() + s1.placed_items.len(), 15);
        assert!(res.utilization > 0.0 && res.utilization <= 100.0);
    }

    #[test]
    fn finite_remnant_without_fallback_reports_unplaced_shortage() {
        let outer = filleted_bracket_polygon(180.0, 399.0, 76.0);
        let input = json!({
            "name": "finite_no_fallback",
            "strip_height": 1510.0,
            "items": [{
                "id": 0,
                "demand": 15,
                "shape": { "type": "simple_polygon", "data": outer }
            }]
        })
        .to_string();

        let cfg = NestingConfig {
            time_limit: Some(10),
            seed: Some(42),
            use_early_termination: true,
            n_workers: 1,
            mode: Some(OptimizationMode::Quick),
            part_spacing: Some(5.0),
            sheet_margin: Some(10.0),
            rotation_mode: Some("auto".to_string()),
            multi_bin: Some(MultiBinConfig {
                max_sheet_width: 2440.0,
                max_sheet_height: 1510.0,
                sheets: Some(vec![SheetSpec {
                    id: Some("rem_only".to_string()),
                    label: None,
                    width: 500.0,
                    height: 920.0,
                    quantity: Some(1),
                    is_remnant: true,
                }]),
                allow_standard_fallback: Some(false),
            }),
            ..Default::default()
        };

        let res = run_nesting_core(&input, &cfg).expect("finite nesting must succeed");
        let mb = res.multi_bin_result.expect("multi_bin_result present");

        assert_eq!(mb.total_sheets, 1);
        assert_eq!(mb.remnant_sheets_used, 1);
        assert!(mb.bins[0].is_remnant);
        assert!(mb.bins[0].placed_items.len() >= 4);
        assert_eq!(
            mb.bins[0].placed_items.len() + mb.unplaced_item_ids.len(),
            15
        );
        assert!(!mb.unplaced_item_ids.is_empty());
    }

    #[test]
    fn irregular_triangle_assorted_sheets_uses_sparrow_remnant_first() {
        let tri = vec![[0.0, 0.0], [320.0, 0.0], [160.0, 220.0]];
        let input = json!({
            "name": "irregular_remnant_case",
            "strip_height": 1220.0,
            "items": [{
                "id": 0,
                "demand": 8,
                "shape": { "type": "simple_polygon", "data": tri }
            }]
        })
        .to_string();

        let cfg = NestingConfig {
            time_limit: Some(10),
            seed: Some(7),
            use_early_termination: true,
            n_workers: 1,
            mode: Some(OptimizationMode::Quick),
            part_spacing: Some(4.0),
            sheet_margin: Some(10.0),
            rotation_mode: Some("auto".to_string()),
            multi_bin: Some(MultiBinConfig {
                max_sheet_width: 2440.0,
                max_sheet_height: 1220.0,
                sheets: Some(vec![SheetSpec {
                    id: Some("rem_tri".to_string()),
                    label: None,
                    width: 700.0,
                    height: 500.0,
                    quantity: Some(1),
                    is_remnant: true,
                }]),
                allow_standard_fallback: Some(true),
            }),
            ..Default::default()
        };

        let res = run_nesting_core(&input, &cfg).expect("sparrow assorted nesting must succeed");
        let mb = res.multi_bin_result.expect("multi_bin_result present");

        assert_eq!(res.solver_used.as_deref(), Some("assorted_sparrow"));
        assert_eq!(res.placements.len(), 8);
        assert!(mb.unplaced_item_ids.is_empty());
        assert_eq!(mb.remnant_sheets_used, 1);
        assert!(mb.bins[0].is_remnant);
        assert!(!mb.bins[0].placed_items.is_empty());
    }
}
