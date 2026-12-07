//! Hybrid Multi-Heuristic Rectilinear / Guillotine & Co-Edge Packer (WASM)
//!
//! Synchronized counterpart of Desktop `src-tauri/src/nesting_engine/rect_packer.rs`.
//! Implements:
//! - Exact separation (`part_spacing`) & `sheet_margin` guarantees matching `jagua-rs` `CDEngine`
//! - All 5 MaxRects placement rules (`BestShortSideFit`, `BestAreaFit`, `BestLongSideFit`,
//!   `BottomLeft`, and `ContactPoint` Co-Edge maximizer) × deterministic/grouped/perturbed
//!   orderings + post-placement left/down compaction
//! - Strip-Width Binary Search (single-strip mode) and finite Multi-Sheet `BinPackingWithLeftovers`
//!   optimization (zero boundary drops, per-sheet & composite SVGs)
//! - Exact straight-edge Common-Line (`shared_cut_length_mm`) detector
//! - Lexicographical `is_better_nesting_output` comparator (monotonic best-of selection)

use crate::nesting::{
    compose_child_world_transform, finalize_multi_bin_metrics, render_composite_multi_sheet_svg,
    render_custom_sheet_svg_styled, transform_ring_and_bbox, BinPlacement, BinResult, HoleChild,
    MultiBinConfig, NestingResult, Placement, MIN_USABLE_REMNANT_MM,
};
use crate::pair_cluster::{BatchClassification, PairClusterSpec};
use jagua_rs::geometry::DTransformation;
use jagua_rs::Instant;
use std::collections::HashMap;

#[derive(Debug, Clone)]
pub(crate) enum RectModuleKind {
    Single {
        item_id: u64,
        orig_x_min: f64,
        orig_y_min: f64,
        net_area: f64,
    },
    Pair {
        spec: PairClusterSpec,
        single_net_area: f64,
    },
}

#[derive(Debug, Clone)]
pub(crate) struct RectModule {
    #[allow(dead_code)]
    uid: usize,
    group_key: u64,
    width: f64,
    height: f64,
    allow_rot_90: bool,
    /// Eligible for selective zero-gap common-line cutting (straight outer edges)
    #[allow(dead_code)]
    co_edge_eligible: bool,
    /// Extra per-side safety padding inside MaxRects space so ineligible modules
    /// keep full `>= sep` clearance even when `enable_common_line == true`
    edge_pad: f64,
    pub(crate) kind: RectModuleKind,
}

impl RectModule {
    #[inline]
    fn expanded_dims(&self, inter_gap: f64) -> (f64, f64) {
        (
            self.width + 2.0 * self.edge_pad + inter_gap,
            self.height + 2.0 * self.edge_pad + inter_gap,
        )
    }

    #[inline]
    pub(crate) fn net_area(&self) -> f64 {
        match &self.kind {
            RectModuleKind::Single { net_area, .. } => *net_area,
            RectModuleKind::Pair { single_net_area, .. } => 2.0 * single_net_area,
        }
    }

    #[inline]
    pub(crate) fn item_id_and_count(&self) -> (u64, usize) {
        match &self.kind {
            RectModuleKind::Single { item_id, .. } => (*item_id, 1),
            RectModuleKind::Pair { spec, .. } => (spec.item_id, 2),
        }
    }

    #[inline]
    fn fits_in_expanded(&self, bin_w: f64, bin_h: f64, inter_gap: f64) -> bool {
        let (ew, eh) = self.expanded_dims(inter_gap);
        let f0 = ew <= bin_w + 1e-6 && eh <= bin_h + 1e-6;
        let f90 = self.allow_rot_90 && eh <= bin_w + 1e-6 && ew <= bin_h + 1e-6;
        f0 || f90
    }
}

#[derive(Debug, Clone, Copy)]
struct FreeRect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

#[derive(Debug, Clone)]
pub(crate) struct PlacedRectModule {
    pub(crate) module_idx: usize,
    /// Coordinates in expanded bin space `[0, bin_w] x [0, bin_h]`
    x: f64,
    y: f64,
    /// Expanded width (`phys_w + sep`)
    w: f64,
    /// Expanded height (`phys_h + sep`)
    h: f64,
    rotated_90: bool,
}

#[derive(Debug, Clone, Copy)]
enum MaxRectsRule {
    BestShortSideFit,
    BestAreaFit,
    BestLongSideFit,
    BottomLeft,
    ContactPoint,
}

const ALL_RULES: [MaxRectsRule; 5] = [
    MaxRectsRule::BestShortSideFit,
    MaxRectsRule::BestAreaFit,
    MaxRectsRule::BestLongSideFit,
    MaxRectsRule::BottomLeft,
    MaxRectsRule::ContactPoint,
];

fn expand_demands_into_modules(
    demands: &HashMap<u64, usize>,
    cls: &BatchClassification,
    sep: f64,
    enable_common_line: bool,
    common_line_kerf_mm: f64,
) -> (Vec<RectModule>, usize) {
    expand_demands_into_modules_for_sheet(
        demands,
        cls,
        None,
        sep,
        enable_common_line,
        common_line_kerf_mm,
    )
}

/// Expand demands into `RectModule`s. When `sheet_usable_bounds = Some((usable_w, usable_h))`,
/// only form `Pair` modules if the pair bbox fits inside that sheet; otherwise leave as `Single`
/// modules so individual parts can still nest onto compact remnants.
pub(crate) fn expand_demands_into_modules_for_sheet(
    demands: &HashMap<u64, usize>,
    cls: &BatchClassification,
    sheet_usable_bounds: Option<(f64, f64)>,
    sep: f64,
    enable_common_line: bool,
    common_line_kerf_mm: f64,
) -> (Vec<RectModule>, usize) {
    let mut modules = Vec::new();
    let mut paired_items_count = 0usize;
    let mut sorted_ids: Vec<u64> = demands.keys().copied().collect();
    sorted_ids.sort_unstable();
    let inter_gap = if enable_common_line {
        common_line_kerf_mm.max(0.0)
    } else {
        sep.max(0.0)
    };
    let ineligible_pad = if enable_common_line {
        (sep.max(0.0) - inter_gap).max(0.0)
    } else {
        0.0
    };

    for id in sorted_ids {
        let qty = demands.get(&id).copied().unwrap_or(0);
        if qty == 0 {
            continue;
        }
        let Some(prof) = cls.profiles.get(&id) else {
            continue;
        };

        let rem_single = if let Some(pair_spec) = cls.pairs.get(&id) {
            let co_edge_eligible = pair_spec.pair_bbox_fill >= 0.85;
            let edge_pad = if co_edge_eligible { 0.0 } else { ineligible_pad };
            let pair_fits_sheet = match sheet_usable_bounds {
                None => true,
                Some((uw, uh)) => {
                    let pw = pair_spec.bbox_width + 2.0 * edge_pad;
                    let ph = pair_spec.bbox_height + 2.0 * edge_pad;
                    let f0 = pw <= uw + 1e-6 && ph <= uh + 1e-6;
                    let f90 = pair_spec.allow_rot_90 && ph <= uw + 1e-6 && pw <= uh + 1e-6;
                    f0 || f90
                }
            };
            if pair_fits_sheet && pair_spec.pair_bbox_fill >= prof.rectangularity * 1.10 {
                let n_pairs = qty / 2;
                for _ in 0..n_pairs {
                    let uid = modules.len();
                    modules.push(RectModule {
                        uid,
                        group_key: 100_000 + id,
                        width: pair_spec.bbox_width,
                        height: pair_spec.bbox_height,
                        allow_rot_90: pair_spec.allow_rot_90,
                        co_edge_eligible,
                        edge_pad,
                        kind: RectModuleKind::Pair {
                            spec: pair_spec.clone(),
                            single_net_area: prof.net_area,
                        },
                    });
                }
                paired_items_count += n_pairs * 2;
                qty % 2
            } else {
                qty
            }
        } else {
            qty
        };

        let single_eligible = prof.is_orthogonal || prof.is_quasi_orthogonal;
        let single_pad = if single_eligible { 0.0 } else { ineligible_pad };
        for _ in 0..rem_single {
            let uid = modules.len();
            modules.push(RectModule {
                uid,
                group_key: id,
                width: prof.bbox_width,
                height: prof.bbox_height,
                allow_rot_90: prof.allow_rot_90,
                co_edge_eligible: single_eligible,
                edge_pad: single_pad,
                kind: RectModuleKind::Single {
                    item_id: id,
                    orig_x_min: prof.bbox_x_min,
                    orig_y_min: prof.bbox_y_min,
                    net_area: prof.net_area,
                },
            });
        }
    }

    (modules, paired_items_count)
}

fn build_module_orderings(modules: &[RectModule]) -> Vec<Vec<usize>> {
    let n = modules.len();
    let base: Vec<usize> = (0..n).collect();
    let mut orders: Vec<Vec<usize>> = Vec::with_capacity(17);

    // 1. Area descending
    let mut o1 = base.clone();
    o1.sort_by(|&a, &b| {
        let aa = modules[a].width * modules[a].height;
        let bb = modules[b].width * modules[b].height;
        bb.total_cmp(&aa).then_with(|| a.cmp(&b))
    });
    orders.push(o1);

    // 2. Max side descending
    let mut o2 = base.clone();
    o2.sort_by(|&a, &b| {
        let ma = modules[a].width.max(modules[a].height);
        let mb = modules[b].width.max(modules[b].height);
        mb.total_cmp(&ma)
            .then_with(|| {
                (modules[b].width * modules[b].height)
                    .total_cmp(&(modules[a].width * modules[a].height))
            })
            .then_with(|| a.cmp(&b))
    });
    orders.push(o2);

    // 3. Longer-dim aligned
    let mut o3 = base.clone();
    o3.sort_by(|&a, &b| {
        let la = (modules[a].width.max(modules[a].height) * 10.0).round() as i64;
        let lb = (modules[b].width.max(modules[b].height) * 10.0).round() as i64;
        lb.cmp(&la)
            .then_with(|| {
                let sa = modules[a].width.min(modules[a].height);
                let sb = modules[b].width.min(modules[b].height);
                sb.total_cmp(&sa)
            })
            .then_with(|| modules[a].group_key.cmp(&modules[b].group_key))
            .then_with(|| a.cmp(&b))
    });
    orders.push(o3);

    // 4. Height descending
    let mut o4 = base.clone();
    o4.sort_by(|&a, &b| {
        modules[b]
            .height
            .total_cmp(&modules[a].height)
            .then_with(|| modules[b].width.total_cmp(&modules[a].width))
            .then_with(|| a.cmp(&b))
    });
    orders.push(o4);

    // 5. Width descending
    let mut o5 = base.clone();
    o5.sort_by(|&a, &b| {
        modules[b]
            .width
            .total_cmp(&modules[a].width)
            .then_with(|| modules[b].height.total_cmp(&modules[a].height))
            .then_with(|| a.cmp(&b))
    });
    orders.push(o5);

    // 6. Perimeter descending
    let mut o6 = base.clone();
    o6.sort_by(|&a, &b| {
        let pa = modules[a].width + modules[a].height;
        let pb = modules[b].width + modules[b].height;
        pb.total_cmp(&pa).then_with(|| a.cmp(&b))
    });
    orders.push(o6);

    // 7..9. Round-robin interleaved by `group_key`
    for chunk_sz in [1usize, 2usize, 3usize] {
        let mut buckets: Vec<(u64, f64, Vec<usize>)> = Vec::new();
        for &idx in &orders[0] {
            let gk = modules[idx].group_key;
            let area = modules[idx].width * modules[idx].height;
            if let Some(b) = buckets.iter_mut().find(|b| b.0 == gk) {
                b.2.push(idx);
            } else {
                buckets.push((gk, area, vec![idx]));
            }
        }
        buckets.sort_by(|a, b| b.1.total_cmp(&a.1));
        let mut cursors = vec![0usize; buckets.len()];
        let mut interleaved = Vec::with_capacity(n);
        while interleaved.len() < n {
            let mut progressed = false;
            for (bi, (_, _, items)) in buckets.iter().enumerate() {
                let take = chunk_sz.min(items.len().saturating_sub(cursors[bi]));
                for _ in 0..take {
                    interleaved.push(items[cursors[bi]]);
                    cursors[bi] += 1;
                    progressed = true;
                }
            }
            if !progressed {
                break;
            }
        }
        orders.push(interleaved);
    }

    // 10..17. Deterministic perturbed-area orderings
    for seed_idx in 0..8_u64 {
        let mut state = 0x9E37_79B9_7F4A_7C15_u64
            .wrapping_add(seed_idx.wrapping_mul(0xBF58_476D_1CE4_E5B9));
        let mut weighted: Vec<(f64, usize)> = (0..n)
            .map(|idx| {
                state = state
                    .wrapping_mul(6364136223846793005)
                    .wrapping_add(1442695040888963407);
                let u = ((state >> 32) as f64) / (u32::MAX as f64);
                let factor = 0.35 + 1.30 * u;
                let base_a = modules[idx].width * modules[idx].height;
                (base_a * factor, idx)
            })
            .collect();
        weighted.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
        orders.push(weighted.into_iter().map(|(_, idx)| idx).collect());
    }

    orders
}

fn overlap_1d(a0: f64, a1: f64, b0: f64, b1: f64) -> f64 {
    (a1.min(b1) - a0.max(b0)).max(0.0)
}

fn contact_point_score(
    placed: &[PlacedRectModule],
    bin_w: f64,
    bin_h: f64,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
) -> f64 {
    let mut contact = 0.0_f64;
    if x <= 1e-5 || (x + w - bin_w).abs() <= 1e-5 {
        contact += h;
    }
    if y <= 1e-5 || (y + h - bin_h).abs() <= 1e-5 {
        contact += w;
    }
    for p in placed {
        if (p.x + p.w - x).abs() <= 1e-4 || (x + w - p.x).abs() <= 1e-4 {
            contact += overlap_1d(p.y, p.y + p.h, y, y + h);
        }
        if (p.y + p.h - y).abs() <= 1e-4 || (y + h - p.y).abs() <= 1e-4 {
            contact += overlap_1d(p.x, p.x + p.w, x, x + w);
        }
    }
    contact
}

pub(crate) struct MaxRectsBin {
    bin_w: f64,
    bin_h: f64,
    free_rects: Vec<FreeRect>,
    pub(crate) placed: Vec<PlacedRectModule>,
}

impl MaxRectsBin {
    fn new(bin_w: f64, bin_h: f64) -> Self {
        Self {
            bin_w,
            bin_h,
            free_rects: vec![FreeRect {
                x: 0.0,
                y: 0.0,
                w: bin_w,
                h: bin_h,
            }],
            placed: Vec::new(),
        }
    }

    fn score_candidate(
        &self,
        ew: f64,
        eh: f64,
        allow_rot_90: bool,
        rule: MaxRectsRule,
    ) -> Option<(f64, f64, f64, f64, bool, f64, f64)> {
        let mut best: Option<(f64, f64, f64, f64, bool, f64, f64)> = None;

        let orientations_a = [(ew, eh, false), (eh, ew, true)];
        let orientations_b = [(eh, ew, true), (ew, eh, false)];
        let single_orient = [(ew, eh, false)];
        let orientations: &[(f64, f64, bool)] = if allow_rot_90 && (ew - eh).abs() > 1e-6 {
            if matches!(rule, MaxRectsRule::BottomLeft) && eh < ew {
                &orientations_b
            } else {
                &orientations_a
            }
        } else {
            &single_orient
        };

        for fr in &self.free_rects {
            for &(cw, ch, rot90) in orientations {
                if cw <= fr.w + 1e-6 && ch <= fr.h + 1e-6 {
                    let x = fr.x;
                    let y = fr.y;
                    let leftover_h = (fr.w - cw).abs();
                    let leftover_v = (fr.h - ch).abs();
                    let short_side = leftover_h.min(leftover_v);
                    let long_side = leftover_h.max(leftover_v);
                    let area_fit = fr.w * fr.h - cw * ch;

                    let (s1, s2) = match rule {
                        MaxRectsRule::BestShortSideFit => (short_side + 1e-4 * x, long_side),
                        MaxRectsRule::BestAreaFit => (area_fit + 0.05 * x, short_side),
                        MaxRectsRule::BestLongSideFit => (long_side + 1e-4 * x, short_side),
                        MaxRectsRule::BottomLeft => (x + cw, y),
                        MaxRectsRule::ContactPoint => {
                            let cp = contact_point_score(
                                &self.placed,
                                self.bin_w,
                                self.bin_h,
                                x,
                                y,
                                cw,
                                ch,
                            );
                            (-cp, x + 0.1 * y)
                        }
                    };

                    let is_better = match best {
                        None => true,
                        Some((_, _, _, _, _, b1, b2)) => {
                            (s1 + 1e-7 < b1) || ((s1 - b1).abs() <= 1e-7 && s2 < b2)
                        }
                    };
                    if is_better {
                        best = Some((x, y, cw, ch, rot90, s1, s2));
                    }
                }
            }
        }

        best
    }

    fn commit_placement(
        &mut self,
        module_idx: usize,
        x: f64,
        y: f64,
        w: f64,
        h: f64,
        rotated_90: bool,
    ) {
        let mut next_free: Vec<FreeRect> = Vec::with_capacity(self.free_rects.len() + 4);
        for fr in &self.free_rects {
            if x >= fr.x + fr.w - 1e-6
                || x + w <= fr.x + 1e-6
                || y >= fr.y + fr.h - 1e-6
                || y + h <= fr.y + 1e-6
            {
                next_free.push(*fr);
                continue;
            }
            if x > fr.x + 1e-6 {
                next_free.push(FreeRect {
                    x: fr.x,
                    y: fr.y,
                    w: x - fr.x,
                    h: fr.h,
                });
            }
            if x + w < fr.x + fr.w - 1e-6 {
                next_free.push(FreeRect {
                    x: x + w,
                    y: fr.y,
                    w: (fr.x + fr.w) - (x + w),
                    h: fr.h,
                });
            }
            if y > fr.y + 1e-6 {
                next_free.push(FreeRect {
                    x: fr.x,
                    y: fr.y,
                    w: fr.w,
                    h: y - fr.y,
                });
            }
            if y + h < fr.y + fr.h - 1e-6 {
                next_free.push(FreeRect {
                    x: fr.x,
                    y: y + h,
                    w: fr.w,
                    h: (fr.y + fr.h) - (y + h),
                });
            }
        }

        // Prune dominated free rectangles
        let mut keep = vec![true; next_free.len()];
        for i in 0..next_free.len() {
            if !keep[i] {
                continue;
            }
            for j in (i + 1)..next_free.len() {
                if !keep[j] {
                    continue;
                }
                let a = next_free[i];
                let b = next_free[j];
                if a.x >= b.x - 1e-6
                    && a.y >= b.y - 1e-6
                    && a.x + a.w <= b.x + b.w + 1e-6
                    && a.y + a.h <= b.y + b.h + 1e-6
                {
                    keep[i] = false;
                    break;
                }
                if b.x >= a.x - 1e-6
                    && b.y >= a.y - 1e-6
                    && b.x + b.w <= a.x + a.w + 1e-6
                    && b.y + b.h <= a.y + a.h + 1e-6
                {
                    keep[j] = false;
                }
            }
        }

        self.free_rects = next_free
            .into_iter()
            .zip(keep)
            .filter_map(|(r, k)| if k && r.w > 1e-4 && r.h > 1e-4 { Some(r) } else { None })
            .collect();

        self.placed.push(PlacedRectModule {
            module_idx,
            x,
            y,
            w,
            h,
            rotated_90,
        });
    }

    fn compact_left_and_down(&mut self) {
        for _pass in 0..2 {
            let mut indices: Vec<usize> = (0..self.placed.len()).collect();
            indices.sort_by(|&a, &b| self.placed[a].x.total_cmp(&self.placed[b].x));
            for &idx in &indices {
                let p = self.placed[idx].clone();
                let mut min_x = 0.0_f64;
                for (other_idx, q) in self.placed.iter().enumerate() {
                    if other_idx == idx {
                        continue;
                    }
                    let y_overlap = q.y < p.y + p.h - 1e-6 && q.y + q.h > p.y + 1e-6;
                    if y_overlap && q.x + q.w <= p.x + 1e-5 {
                        min_x = min_x.max(q.x + q.w);
                    }
                }
                if min_x < p.x {
                    self.placed[idx].x = min_x;
                }
            }

            indices.sort_by(|&a, &b| self.placed[a].y.total_cmp(&self.placed[b].y));
            for &idx in &indices {
                let p = self.placed[idx].clone();
                let mut min_y = 0.0_f64;
                for (other_idx, q) in self.placed.iter().enumerate() {
                    if other_idx == idx {
                        continue;
                    }
                    let x_overlap = q.x < p.x + p.w - 1e-6 && q.x + q.w > p.x + 1e-6;
                    if x_overlap && q.y + q.h <= p.y + 1e-5 {
                        min_y = min_y.max(q.y + q.h);
                    }
                }
                if min_y < p.y {
                    self.placed[idx].y = min_y;
                }
            }
        }
    }

    /// Physical right-most coordinate relative to sheet `0.0`
    fn physical_width_used(
        &self,
        border_x: f64,
        inter_gap: f64,
        modules: &[RectModule],
    ) -> f64 {
        if self.placed.is_empty() {
            0.0
        } else {
            let max_phys_right = self
                .placed
                .iter()
                .map(|p| p.x + p.w - inter_gap - modules[p.module_idx].edge_pad)
                .fold(0.0_f64, f64::max);
            border_x + max_phys_right
        }
    }

    /// Right-most coordinate in expanded bin space `[0, bin_w]` (used as safe binary-search upper bound)
    fn max_expanded_right(&self) -> f64 {
        self.placed
            .iter()
            .map(|p| p.x + p.w)
            .fold(0.0_f64, f64::max)
    }
}

pub(crate) struct SingleSheetRectPack {
    pub(crate) modules: Vec<RectModule>,
    pub(crate) bin: MaxRectsBin,
    pub(crate) width_used: f64,
    pub(crate) net_area_placed: f64,
    pub(crate) placed_all_remaining: bool,
    pub(crate) paired_items_placed: usize,
}

/// Phase 5 helper: pack the highest-density subset of `remaining_demands` onto a single
/// finite sheet `(sheet_w, sheet_h)` across multiple MaxRects heuristics and orderings,
/// then compress horizontally to maximize contiguous right-hand usable remnant.
#[allow(clippy::too_many_arguments)]
pub(crate) fn pack_single_sheet_rectilinear(
    remaining_demands: &HashMap<u64, usize>,
    cls: &BatchClassification,
    sheet_w: f64,
    sheet_h: f64,
    sep: f64,
    border: f64,
    enable_common_line: bool,
    common_line_kerf_mm: f64,
) -> Option<SingleSheetRectPack> {
    let co_edge_gap = common_line_kerf_mm.max(0.0);
    let inter_gap = if enable_common_line {
        co_edge_gap
    } else {
        sep.max(0.0)
    };
    let usable_w = sheet_w - 2.0 * border;
    let usable_h = sheet_h - 2.0 * border;
    if usable_w <= sep + 1.0 || usable_h <= sep + 1.0 {
        return None;
    }
    let exp_bin_w = usable_w + inter_gap;
    let exp_bin_h = usable_h + inter_gap;

    let (modules, _) = expand_demands_into_modules_for_sheet(
        remaining_demands,
        cls,
        Some((usable_w, usable_h)),
        sep,
        enable_common_line,
        co_edge_gap,
    );
    if modules.is_empty() {
        return None;
    }

    let total_modules = modules.len();
    let any_fits = modules
        .iter()
        .any(|m| m.fits_in_expanded(exp_bin_w, exp_bin_h, inter_gap));
    if !any_fits {
        return None;
    }

    let all_orders = build_module_orderings(&modules);
    let orders = &all_orders[..all_orders.len().min(8)];

    let mut best_bin: Option<MaxRectsBin> = None;
    let mut best_net_area = -1.0_f64;
    let mut best_placed_all = false;
    let mut best_width_used = f64::INFINITY;
    let mut best_cp = -1.0_f64;

    for order in orders {
        for &rule in &ALL_RULES {
            let mut bin = MaxRectsBin::new(exp_bin_w, exp_bin_h);
            for &m_idx in order {
                let m = &modules[m_idx];
                if !m.fits_in_expanded(exp_bin_w, exp_bin_h, inter_gap) {
                    continue;
                }
                let (ew, eh) = m.expanded_dims(inter_gap);
                if let Some((x, y, w, h, r90, _, _)) =
                    bin.score_candidate(ew, eh, m.allow_rot_90, rule)
                {
                    bin.commit_placement(m_idx, x, y, w, h, r90);
                }
            }

            if bin.placed.is_empty() {
                continue;
            }
            bin.compact_left_and_down();
            let width_used = bin.physical_width_used(border, inter_gap, &modules).min(sheet_w);
            let placed_all = bin.placed.len() == total_modules;
            let net_area: f64 = bin.placed.iter().map(|p| modules[p.module_idx].net_area()).sum();
            let cp: f64 = bin
                .placed
                .iter()
                .map(|p| contact_point_score(&bin.placed, exp_bin_w, exp_bin_h, p.x, p.y, p.w, p.h))
                .sum();

            let is_better = if best_bin.is_none() {
                true
            } else if placed_all != best_placed_all {
                placed_all
            } else if placed_all {
                width_used + 1e-2 < best_width_used
                    || ((width_used - best_width_used).abs() <= 1e-2 && cp > best_cp)
            } else {
                net_area > best_net_area + 1.0
                    || ((net_area - best_net_area).abs() <= 1.0
                        && (width_used + 1e-2 < best_width_used
                            || ((width_used - best_width_used).abs() <= 1e-2 && cp > best_cp)))
            };

            if is_better {
                best_bin = Some(bin);
                best_net_area = net_area;
                best_placed_all = placed_all;
                best_width_used = width_used;
                best_cp = cp;
            }
        }
    }

    let mut winner = best_bin?;

    let subset_indices: Vec<usize> = winner.placed.iter().map(|p| p.module_idx).collect();
    let mut best_w = winner
        .physical_width_used(border, inter_gap, &modules)
        .min(sheet_w);
    for &sub_rule in &ALL_RULES {
        let mut lo = 10.0_f64;
        let mut hi = exp_bin_w;
        let mut best_sub: Option<MaxRectsBin> = None;
        for _ in 0..10 {
            let mid = 0.5 * (lo + hi);
            let mut sb = MaxRectsBin::new(mid, exp_bin_h);
            let mut ok = true;
            for &mi in &subset_indices {
                let mm = &modules[mi];
                let (ew, eh) = mm.expanded_dims(inter_gap);
                if let Some((x, y, w, h, r90, _, _)) =
                    sb.score_candidate(ew, eh, mm.allow_rot_90, sub_rule)
                {
                    sb.commit_placement(mi, x, y, w, h, r90);
                } else {
                    ok = false;
                    break;
                }
            }
            if ok {
                sb.compact_left_and_down();
                hi = mid.min(sb.max_expanded_right());
                best_sub = Some(sb);
            } else {
                lo = mid;
            }
        }
        if let Some(sb) = best_sub {
            let w_used = sb.physical_width_used(border, inter_gap, &modules).min(sheet_w);
            if w_used + 1e-3 < best_w {
                best_w = w_used;
                winner = sb;
            }
        }
    }

    let width_used = winner
        .physical_width_used(border, inter_gap, &modules)
        .min(sheet_w);
    let net_area_placed: f64 = winner
        .placed
        .iter()
        .map(|p| modules[p.module_idx].net_area())
        .sum();
    let paired_items_placed: usize = winner
        .placed
        .iter()
        .filter_map(|p| match &modules[p.module_idx].kind {
            RectModuleKind::Pair { .. } => Some(2usize),
            RectModuleKind::Single { .. } => None,
        })
        .sum();

    Some(SingleSheetRectPack {
        modules,
        bin: winner,
        width_used,
        net_area_placed,
        placed_all_remaining: best_placed_all,
        paired_items_placed,
    })
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn materialize_sheet_placements(
    placed_modules: &[PlacedRectModule],
    modules: &[RectModule],
    border_x: f64,
    border_y: f64,
    sheet_x_origin: f64,
    outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
    hole_children: &[HoleChild],
    host_copy_cursor: &mut HashMap<u64, usize>,
) -> (
    Vec<Placement>,
    Vec<BinPlacement>,
    Vec<(usize, Vec<(f64, f64)>, bool)>,
    f64,
) {
    let mut sheet_global_layouts = Vec::new();
    let mut bin_placements = Vec::new();
    let mut svg_items = Vec::new();
    let mut sheet_net_area = 0.0_f64;

    let mut emit_single = |item_id: u64,
                           local_sheet_dt: DTransformation,
                           net_area: f64,
                           cursor: &mut HashMap<u64, usize>| {
        let copy_idx = {
            let e = cursor.entry(item_id).or_insert(0);
            let cur = *e;
            *e += 1;
            cur
        };

        let empty_ring = Vec::new();
        let ring = outer_by_id.get(&item_id).unwrap_or(&empty_ring);
        let (local_pts, l_bx, _l_by, l_bw, _l_bh) = transform_ring_and_bbox(ring, &local_sheet_dt);
        if !local_pts.is_empty() {
            svg_items.push((item_id as usize, local_pts, false));
        }

        let (ltx, lty) = local_sheet_dt.translation();
        let local_x = ltx as f64;
        let local_y = lty as f64;
        let rot_deg = local_sheet_dt.rotation().to_degrees() as f64;
        let refl = false; // Strictly enforce sheet-metal no-mirror invariant

        sheet_net_area += net_area;

        bin_placements.push(BinPlacement {
            item_id: item_id as usize,
            x: local_x,
            y: local_y,
            rotation: rot_deg,
            original_strip_x: sheet_x_origin + local_x,
            reflected: refl,
            ext_transform: true,
            nested_in_hole_of: None,
        });

        sheet_global_layouts.push(Placement {
            item_id: item_id as usize,
            x: sheet_x_origin + local_x,
            y: local_y,
            rotation: rot_deg,
            reflected: refl,
            ext_transform: true,
            nested_in_hole_of: None,
            bbox_x_min: sheet_x_origin + l_bx,
            bbox_width: l_bw,
            net_area,
        });

        // Attach any Part-in-Hole children belonging to `(item_id, copy_idx)`
        for child in hole_children
            .iter()
            .filter(|hp| hp.host_id == item_id && hp.host_copy_idx == copy_idx)
        {
            let child_local_dt =
                compose_child_world_transform(&child.local_ext_dt, &local_sheet_dt);
            let c_ring = outer_by_id.get(&child.child_id).unwrap_or(&empty_ring);
            let (c_pts, c_bx, _c_by, c_bw, _c_bh) =
                transform_ring_and_bbox(c_ring, &child_local_dt);
            if !c_pts.is_empty() {
                svg_items.push((child.child_id as usize, c_pts, true));
            }
            let (ctx, cty) = child_local_dt.translation();
            let clx = ctx as f64;
            let cly = cty as f64;
            let c_rot = child_local_dt.rotation().to_degrees() as f64;
            let c_refl = child_local_dt.reflected;

            sheet_net_area += child.child_net_area;

            bin_placements.push(BinPlacement {
                item_id: child.child_id as usize,
                x: clx,
                y: cly,
                rotation: c_rot,
                original_strip_x: sheet_x_origin + clx,
                reflected: c_refl,
                ext_transform: true,
                nested_in_hole_of: Some(item_id as usize),
            });

            sheet_global_layouts.push(Placement {
                item_id: child.child_id as usize,
                x: sheet_x_origin + clx,
                y: cly,
                rotation: c_rot,
                reflected: c_refl,
                ext_transform: true,
                nested_in_hole_of: Some(item_id as usize),
                bbox_x_min: sheet_x_origin + c_bx,
                bbox_width: c_bw,
                net_area: child.child_net_area,
            });
        }
    };

    for pm in placed_modules {
        let m = &modules[pm.module_idx];
        let target_x = border_x + pm.x + m.edge_pad;
        let target_y = border_y + pm.y + m.edge_pad;

        match &m.kind {
            RectModuleKind::Single {
                item_id,
                orig_x_min,
                orig_y_min,
                net_area,
            } => {
                let dt = if !pm.rotated_90 {
                    DTransformation::new(
                        0.0,
                        (
                            (target_x - orig_x_min) as f32,
                            (target_y - orig_y_min) as f32,
                        ),
                    )
                } else {
                    let orig_y_max = orig_y_min + m.height;
                    DTransformation::new(
                        std::f32::consts::FRAC_PI_2,
                        (
                            (target_x + orig_y_max) as f32,
                            (target_y - orig_x_min) as f32,
                        ),
                    )
                };
                emit_single(*item_id, dt, *net_area, host_copy_cursor);
            }
            RectModuleKind::Pair {
                spec,
                single_net_area,
            } => {
                let cluster_sheet_dt = if !pm.rotated_90 {
                    DTransformation::new(0.0, (target_x as f32, target_y as f32))
                } else {
                    DTransformation::new(
                        std::f32::consts::FRAC_PI_2,
                        ((target_x + spec.bbox_height) as f32, target_y as f32),
                    )
                };
                let dt_a = compose_child_world_transform(&spec.member_a_local_dt, &cluster_sheet_dt);
                let dt_b = compose_child_world_transform(&spec.member_b_local_dt, &cluster_sheet_dt);
                emit_single(spec.item_id, dt_a, *single_net_area, host_copy_cursor);
                emit_single(spec.item_id, dt_b, *single_net_area, host_copy_cursor);
            }
        }
    }

    (sheet_global_layouts, bin_placements, svg_items, sheet_net_area)
}

/// Pack a Single Strip (`multi_bin == None`) using Strip-Width Binary Search across all
/// 5 MaxRects rules (`BestShortSideFit`, `BestAreaFit`, `BestLongSideFit`, `BottomLeft`, `ContactPoint`).
#[allow(clippy::too_many_arguments)]
pub(crate) fn pack_rectilinear_strip(
    remaining_demands: &HashMap<u64, usize>,
    cls: &BatchClassification,
    outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
    hole_children: &[HoleChild],
    original_strip_height: f64,
    effective_separation: f64,
    sheet_margin: Option<f64>,
    enable_common_line: bool,
    common_line_kerf_mm: f64,
    start_time: Instant,
) -> Option<NestingResult> {
    let sep = effective_separation.max(0.0);
    let co_edge_gap = common_line_kerf_mm.max(0.0);
    let inter_gap = if enable_common_line { co_edge_gap } else { sep };
    let (modules, paired_items_count) = expand_demands_into_modules(
        remaining_demands,
        cls,
        sep,
        enable_common_line,
        co_edge_gap,
    );
    if modules.is_empty() {
        return None;
    }

    let border = sep.max(sheet_margin.unwrap_or(0.0));
    let usable_h = original_strip_height - 2.0 * border;
    if usable_h <= sep + 1.0 {
        return None;
    }
    let exp_bin_h = usable_h + inter_gap;

    let mut total_mod_area = 0.0_f64;
    let mut max_single_dim = 0.0_f64;
    for m in &modules {
        let (ew, eh) = m.expanded_dims(inter_gap);
        let fits_0 = eh <= exp_bin_h + 1e-6;
        let fits_90 = m.allow_rot_90 && ew <= exp_bin_h + 1e-6;
        if !fits_0 && !fits_90 {
            return None;
        }
        total_mod_area += ew * eh;
        max_single_dim = max_single_dim.max(ew.max(eh));
    }

    let min_possible_w = (total_mod_area / exp_bin_h).max(max_single_dim * 0.5);
    let upper_w = (total_mod_area / exp_bin_h) * 2.4 + max_single_dim * 2.0 + 200.0;

    let all_orders = build_module_orderings(&modules);
    let orders = if modules.len() > 60 {
        &all_orders[..all_orders.len().min(9)]
    } else {
        &all_orders[..]
    };
    let bs_iters = if modules.len() > 60 { 10 } else { 14 };

    let mut best_bin: Option<MaxRectsBin> = None;
    let mut best_phys_strip_w = f64::INFINITY;
    let mut best_cp = -1.0_f64;

    for order in orders {
        for &rule in &ALL_RULES {
            let try_width = |cand_exp_w: f64| -> Option<MaxRectsBin> {
                let mut bin = MaxRectsBin::new(cand_exp_w, exp_bin_h);
                for &m_idx in order {
                    let m = &modules[m_idx];
                    let (ew, eh) = m.expanded_dims(inter_gap);
                    let (x, y, w, h, r90, _, _) =
                        bin.score_candidate(ew, eh, m.allow_rot_90, rule)?;
                    bin.commit_placement(m_idx, x, y, w, h, r90);
                }
                Some(bin)
            };

            let Some(mut hi_bin) = try_width(upper_w) else {
                continue;
            };
            hi_bin.compact_left_and_down();
            let mut hi = hi_bin.max_expanded_right();
            let mut lo = min_possible_w;

            for _ in 0..bs_iters {
                let mid = 0.5 * (lo + hi);
                if let Some(mut mid_bin) = try_width(mid) {
                    mid_bin.compact_left_and_down();
                    let achieved = mid_bin.max_expanded_right();
                    hi = achieved.min(mid);
                    hi_bin = mid_bin;
                } else {
                    lo = mid;
                }
            }

            let phys_strip_w = hi_bin.physical_width_used(border, inter_gap, &modules) + border;
            let cp: f64 = hi_bin
                .placed
                .iter()
                .map(|p| contact_point_score(&hi_bin.placed, hi, exp_bin_h, p.x, p.y, p.w, p.h))
                .sum();

            if phys_strip_w + 1e-3 < best_phys_strip_w
                || ((phys_strip_w - best_phys_strip_w).abs() <= 1e-3 && cp > best_cp)
            {
                best_phys_strip_w = phys_strip_w;
                best_cp = cp;
                best_bin = Some(hi_bin);
            }
        }
    }

    let winner = best_bin?;
    let mut host_copy_cursor = HashMap::new();
    let (global_layouts, _, svg_items, total_net_placed) = materialize_sheet_placements(
        &winner.placed,
        &modules,
        border,
        border,
        0.0,
        outer_by_id,
        hole_children,
        &mut host_copy_cursor,
    );

    let strip_area = best_phys_strip_w * original_strip_height;
    let util_ratio = if strip_area > 0.0 {
        total_net_placed / strip_area
    } else {
        0.0
    };

    let (shared_cut_mm, shared_segs) = if enable_common_line {
        detect_shared_cut_segments(&global_layouts, outer_by_id, co_edge_gap + 0.15, 10.0)
    } else {
        (
            compute_shared_cut_length_mm(&global_layouts, outer_by_id, effective_separation),
            Vec::new(),
        )
    };

    let mut svg = render_custom_sheet_svg_styled(
        best_phys_strip_w,
        original_strip_height,
        0,
        util_ratio,
        &svg_items,
        None,
        false,
        best_phys_strip_w,
        0.0,
    );
    if enable_common_line && !shared_segs.is_empty() {
        svg = inject_common_line_svg_overlay(
            svg,
            &shared_segs,
            best_phys_strip_w.min(original_strip_height),
        );
    }

    Some(NestingResult {
        svg,
        // WASM top-level `utilization` is percentage (0..100), matching `wasmOutputMapper.ts`!
        utilization: util_ratio * 100.0,
        strip_width: best_phys_strip_w,
        strip_height: original_strip_height,
        placements: global_layouts,
        computation_time_secs: start_time.elapsed().as_secs_f64(),
        multi_bin_result: None,
        solver_used: Some("hybrid_rectilinear_wasm".to_string()),
        paired_items_count: (paired_items_count > 0).then_some(paired_items_count),
        shared_cut_length_mm: (shared_cut_mm > 1.0).then_some(shared_cut_mm),
        common_line_enabled: enable_common_line.then_some(true),
    })
}

/// Pack Finite Sheets (`multi_bin == Some`) using 5-rule MaxRects + ContactPoint +
/// horizontal width binary-search compaction, optimizing `BinPackingWithLeftovers`.
#[allow(clippy::too_many_arguments)]
pub(crate) fn pack_rectilinear_multi_sheet(
    remaining_demands: &HashMap<u64, usize>,
    cls: &BatchClassification,
    outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
    hole_children: &[HoleChild],
    original_strip_height: f64,
    effective_separation: f64,
    sheet_margin: Option<f64>,
    mb_config: &MultiBinConfig,
    enable_common_line: bool,
    common_line_kerf_mm: f64,
    start_time: Instant,
) -> Option<NestingResult> {
    let sep = effective_separation.max(0.0);
    let co_edge_gap = common_line_kerf_mm.max(0.0);
    let inter_gap = if enable_common_line { co_edge_gap } else { sep };
    let (modules, paired_items_count) = expand_demands_into_modules(
        remaining_demands,
        cls,
        sep,
        enable_common_line,
        co_edge_gap,
    );
    if modules.is_empty() {
        return None;
    }

    let max_sheet_w = mb_config.max_sheet_width;
    let border = sep.max(sheet_margin.unwrap_or(0.0));
    let usable_w = max_sheet_w - 2.0 * border;
    let usable_h = original_strip_height - 2.0 * border;
    if usable_w <= sep + 1.0 || usable_h <= sep + 1.0 {
        return None;
    }
    let exp_bin_w = usable_w + inter_gap;
    let exp_bin_h = usable_h + inter_gap;

    for m in &modules {
        let (ew, eh) = m.expanded_dims(inter_gap);
        let fits_0 = ew <= exp_bin_w + 1e-6 && eh <= exp_bin_h + 1e-6;
        let fits_90 = m.allow_rot_90 && eh <= exp_bin_w + 1e-6 && ew <= exp_bin_h + 1e-6;
        if !fits_0 && !fits_90 {
            return None;
        }
    }

    let all_orders = build_module_orderings(&modules);
    let large_batch = modules.len() > 60;
    let orders = if large_batch {
        &all_orders[..all_orders.len().min(9)]
    } else {
        &all_orders[..]
    };
    let top_keep = if enable_common_line { 6 } else { 4 };

    let compress_bins_horizontally = |bins: &mut Vec<MaxRectsBin>| {
        for bin_item in bins.iter_mut() {
            let subset_indices: Vec<usize> = bin_item.placed.iter().map(|p| p.module_idx).collect();
            bin_item.compact_left_and_down();
            let mut best_w = bin_item.physical_width_used(border, inter_gap, &modules);

            for &sub_rule in &ALL_RULES {
                let mut lo = 10.0_f64;
                let mut hi = exp_bin_w;
                let mut best_sub: Option<MaxRectsBin> = None;
                for _ in 0..10 {
                    let mid = 0.5 * (lo + hi);
                    let mut sb = MaxRectsBin::new(mid, exp_bin_h);
                    let mut ok = true;
                    for &mi in &subset_indices {
                        let mm = &modules[mi];
                        let (ew, eh) = mm.expanded_dims(inter_gap);
                        if let Some((x, y, w, h, r90, _, _)) =
                            sb.score_candidate(ew, eh, mm.allow_rot_90, sub_rule)
                        {
                            sb.commit_placement(mi, x, y, w, h, r90);
                        } else {
                            ok = false;
                            break;
                        }
                    }
                    if ok {
                        sb.compact_left_and_down();
                        hi = mid.min(sb.max_expanded_right());
                        best_sub = Some(sb);
                    } else {
                        lo = mid;
                    }
                }
                if let Some(sb) = best_sub {
                    let w_used = sb.physical_width_used(border, inter_gap, &modules);
                    if w_used + 1e-3 < best_w {
                        best_w = w_used;
                        *bin_item = sb;
                    }
                }
            }
        }
    };

    let score_bins = |bins: &mut Vec<MaxRectsBin>| -> (usize, i64, i64, i64) {
        bins.sort_by(|a, b| {
            let wa = a.physical_width_used(border, inter_gap, &modules);
            let wb = b.physical_width_used(border, inter_gap, &modules);
            wb.total_cmp(&wa)
        });
        let n_sheets = bins.len();
        let last_w = bins
            .last()
            .map(|b| b.physical_width_used(border, inter_gap, &modules))
            .unwrap_or(0.0);
        let raw_rem = (max_sheet_w - last_w).max(0.0);
        let eff_sheets = if raw_rem >= MIN_USABLE_REMNANT_MM {
            ((n_sheets - 1) as f64) + (last_w / max_sheet_w).clamp(0.0, 1.0)
        } else {
            n_sheets as f64
        };
        let total_cp: f64 = bins
            .iter()
            .map(|b| {
                b.placed
                    .iter()
                    .map(|p| {
                        contact_point_score(&b.placed, exp_bin_w, exp_bin_h, p.x, p.y, p.w, p.h)
                    })
                    .sum::<f64>()
            })
            .sum();
        (
            n_sheets,
            (eff_sheets * 100_000.0).round() as i64,
            (last_w * 1_000.0).round() as i64,
            -(total_cp * 100.0).round() as i64,
        )
    };

    let mut best_bins: Option<Vec<MaxRectsBin>> = None;
    let mut best_key: Option<(usize, i64, i64, i64)> = None;
    let mut top_large_candidates: Vec<((usize, i64, i64, i64), Vec<MaxRectsBin>)> = Vec::new();

    for order in orders {
        for &rule in &ALL_RULES {
            let mut single_bin_seen = false;
            for &best_across_open_bins in &[true, false] {
                if !best_across_open_bins && single_bin_seen {
                    continue;
                }
                let mut bins: Vec<MaxRectsBin> = Vec::new();
                let mut feasible = true;

                for &m_idx in order {
                    let m = &modules[m_idx];
                    let (ew, eh) = m.expanded_dims(inter_gap);

                    let chosen = if best_across_open_bins {
                        let mut best_open: Option<(usize, (f64, f64, f64, f64, bool, f64, f64))> =
                            None;
                        for (b_idx, b) in bins.iter().enumerate() {
                            if let Some(cand) = b.score_candidate(ew, eh, m.allow_rot_90, rule) {
                                let better = match best_open {
                                    None => true,
                                    Some((_, (_, _, _, _, _, s1, s2))) => {
                                        cand.5 + 1e-7 < s1
                                            || ((cand.5 - s1).abs() <= 1e-7 && cand.6 < s2)
                                    }
                                };
                                if better {
                                    best_open = Some((b_idx, cand));
                                }
                            }
                        }
                        best_open
                    } else {
                        bins.iter().enumerate().find_map(|(b_idx, b)| {
                            b.score_candidate(ew, eh, m.allow_rot_90, rule)
                                .map(|c| (b_idx, c))
                        })
                    };

                    if let Some((b_idx, (x, y, w, h, r90, _, _))) = chosen {
                        bins[b_idx].commit_placement(m_idx, x, y, w, h, r90);
                    } else {
                        let mut new_bin = MaxRectsBin::new(exp_bin_w, exp_bin_h);
                        if let Some((x, y, w, h, r90, _, _)) =
                            new_bin.score_candidate(ew, eh, m.allow_rot_90, rule)
                        {
                            new_bin.commit_placement(m_idx, x, y, w, h, r90);
                            bins.push(new_bin);
                        } else {
                            feasible = false;
                            break;
                        }
                    }
                }

                if !feasible || bins.is_empty() {
                    continue;
                }
                if best_across_open_bins && bins.len() <= 1 {
                    single_bin_seen = true;
                }

                if large_batch {
                    for b in bins.iter_mut() {
                        b.compact_left_and_down();
                    }
                    let prelim_key = score_bins(&mut bins);
                    if top_large_candidates.len() < top_keep
                        || prelim_key < top_large_candidates.last().unwrap().0
                    {
                        top_large_candidates.push((prelim_key, bins));
                        top_large_candidates.sort_by_key(|c| c.0);
                        top_large_candidates.truncate(top_keep);
                    }
                } else {
                    compress_bins_horizontally(&mut bins);
                    let key = score_bins(&mut bins);
                    if best_key.is_none_or(|bk| key < bk) {
                        best_key = Some(key);
                        best_bins = Some(bins);
                    }
                }
            }
        }
    }

    if large_batch {
        for (_, mut cand_bins) in top_large_candidates {
            compress_bins_horizontally(&mut cand_bins);
            let key = score_bins(&mut cand_bins);
            if best_key.is_none_or(|bk| key < bk) {
                best_key = Some(key);
                best_bins = Some(cand_bins);
            }
        }
    }

    let winning_bins = best_bins?;
    let sheet_area = max_sheet_w * original_strip_height;
    let mut host_copy_cursor = HashMap::new();
    let mut bin_results = Vec::with_capacity(winning_bins.len());
    let mut global_layouts = Vec::new();
    let mut shared_cut_mm = 0.0_f64;
    let mut composite_shared_segs: Vec<[f64; 4]> = Vec::new();

    for (sheet_idx, b) in winning_bins.iter().enumerate() {
        let sheet_x_origin = (sheet_idx as f64) * max_sheet_w;
        let (sheet_global, bin_placements, svg_items, sheet_net_area) =
            materialize_sheet_placements(
                &b.placed,
                &modules,
                border,
                border,
                sheet_x_origin,
                outer_by_id,
                hole_children,
                &mut host_copy_cursor,
            );
        let (sheet_shared_mm, sheet_global_segs) = if enable_common_line {
            detect_shared_cut_segments(&sheet_global, outer_by_id, co_edge_gap + 0.15, 10.0)
        } else {
            (
                compute_shared_cut_length_mm(&sheet_global, outer_by_id, effective_separation),
                Vec::new(),
            )
        };
        shared_cut_mm += sheet_shared_mm;

        let width_used = b
            .physical_width_used(border, inter_gap, &modules)
            .min(max_sheet_w);
        let sheet_util = if sheet_area > 0.0 {
            sheet_net_area / sheet_area
        } else {
            0.0
        };
        let raw_rem = (max_sheet_w - width_used).max(0.0);
        let usable_rem_w = if raw_rem >= MIN_USABLE_REMNANT_MM {
            raw_rem
        } else {
            0.0
        };
        let mut sheet_svg = render_custom_sheet_svg_styled(
            max_sheet_w,
            original_strip_height,
            sheet_idx,
            sheet_util,
            &svg_items,
            None,
            false,
            width_used,
            usable_rem_w,
        );
        if enable_common_line && !sheet_global_segs.is_empty() {
            let local_segs: Vec<[f64; 4]> = sheet_global_segs
                .iter()
                .map(|&[x1, y1, x2, y2]| [x1 - sheet_x_origin, y1, x2 - sheet_x_origin, y2])
                .collect();
            sheet_svg = inject_common_line_svg_overlay(
                sheet_svg,
                &local_segs,
                max_sheet_w.min(original_strip_height),
            );
            composite_shared_segs.extend(sheet_global_segs);
        }

        bin_results.push(BinResult {
            bin_index: sheet_idx,
            width_used,
            height: original_strip_height,
            max_width: max_sheet_w,
            placed_items: bin_placements,
            utilization: sheet_util,
            svg_string: Some(sheet_svg),
            sheet_id: None,
            sheet_label: None,
            is_remnant: false,
            usable_remnant_width: usable_rem_w,
        });
        global_layouts.extend(sheet_global);
    }

    let mb_result =
        finalize_multi_bin_metrics(bin_results, original_strip_height, max_sheet_w, Vec::new());

    let total_strip_width = if mb_result.total_sheets == 0 {
        0.0
    } else {
        ((mb_result.total_sheets - 1) as f64) * max_sheet_w
            + mb_result.bins.last().map(|b| b.width_used).unwrap_or(0.0)
    };
    let total_net_placed: f64 = global_layouts.iter().map(|p| p.net_area).sum();
    let total_strip_area = total_strip_width * original_strip_height;
    let strip_util_ratio = if total_strip_area > 0.0 {
        total_net_placed / total_strip_area
    } else {
        0.0
    };

    let mut composite_svg = render_composite_multi_sheet_svg(
        &mb_result,
        original_strip_height,
        &global_layouts,
        outer_by_id,
    );
    if enable_common_line && !composite_shared_segs.is_empty() {
        composite_svg = inject_common_line_svg_overlay(
            composite_svg,
            &composite_shared_segs,
            original_strip_height,
        );
    }

    Some(NestingResult {
        svg: composite_svg,
        // WASM top-level `utilization` is percentage (0..100), matching `wasmOutputMapper.ts`!
        utilization: strip_util_ratio * 100.0,
        strip_width: total_strip_width,
        strip_height: original_strip_height,
        placements: global_layouts,
        computation_time_secs: start_time.elapsed().as_secs_f64(),
        multi_bin_result: Some(mb_result),
        solver_used: Some("hybrid_rectilinear_wasm".to_string()),
        paired_items_count: (paired_items_count > 0).then_some(paired_items_count),
        shared_cut_length_mm: (shared_cut_mm > 1.0).then_some(shared_cut_mm),
        common_line_enabled: enable_common_line.then_some(true),
    })
}

fn merge_1d_intervals(intervals: &mut [(f64, f64)]) -> Vec<(f64, f64)> {
    if intervals.is_empty() {
        return Vec::new();
    }
    intervals.sort_by(|a, b| a.0.total_cmp(&b.0).then_with(|| a.1.total_cmp(&b.1)));
    let mut merged: Vec<(f64, f64)> = Vec::with_capacity(intervals.len());
    let mut cur = intervals[0];
    for &(s, e) in &intervals[1..] {
        if s <= cur.1 + 0.05 {
            cur.1 = cur.1.max(e);
        } else {
            merged.push(cur);
            cur = (s, e);
        }
    }
    merged.push(cur);
    merged
}

/// Detect collinear axis-aligned straight outer edges of neighboring placed items separated by
/// `<= max_gap` with at least `min_overlap` mm overlap, merging collinear intervals to avoid
/// double-counting or duplicate overlay strokes.
pub fn detect_shared_cut_segments(
    placements: &[Placement],
    outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
    max_gap: f64,
    min_overlap: f64,
) -> (f64, Vec<[f64; 4]>) {
    let mut v_segs: Vec<(f64, f64, f64, usize)> = Vec::new();
    let mut h_segs: Vec<(f64, f64, f64, usize)> = Vec::new();

    for (inst_idx, p) in placements.iter().enumerate() {
        // Hole-nested children live inside host cutouts and cannot share outer common-line cuts
        if p.nested_in_hole_of.is_some() {
            continue;
        }
        let Some(ring) = outer_by_id.get(&(p.item_id as u64)) else {
            continue;
        };
        let dt = DTransformation::new(
            (p.rotation as f32).to_radians(),
            (p.x as f32, p.y as f32),
        )
        .with_reflection(p.reflected);
        let (pts, _, _, _, _) = transform_ring_and_bbox(ring, &dt);
        for i in 0..pts.len() {
            let (x1, y1) = pts[i];
            let (x2, y2) = pts[(i + 1) % pts.len()];
            let dx = (x2 - x1).abs();
            let dy = (y2 - y1).abs();
            if dx <= 0.05 && dy >= min_overlap {
                v_segs.push((0.5 * (x1 + x2), y1.min(y2), y1.max(y2), inst_idx));
            } else if dy <= 0.05 && dx >= min_overlap {
                h_segs.push((0.5 * (y1 + y2), x1.min(x2), x1.max(x2), inst_idx));
            }
        }
    }

    let mut v_buckets: HashMap<i64, (f64, usize, Vec<(f64, f64)>)> = HashMap::new();
    v_segs.sort_by(|a, b| a.0.total_cmp(&b.0));
    for i in 0..v_segs.len() {
        for j in (i + 1)..v_segs.len() {
            let gap = v_segs[j].0 - v_segs[i].0;
            if gap > max_gap {
                break;
            }
            if v_segs[i].3 == v_segs[j].3 {
                continue;
            }
            let a = v_segs[i].1.max(v_segs[j].1);
            let b = v_segs[i].2.min(v_segs[j].2);
            if b - a >= min_overlap {
                let mid = 0.5 * (v_segs[i].0 + v_segs[j].0);
                let key = (mid * 4.0).round() as i64;
                let entry = v_buckets.entry(key).or_insert((0.0, 0, Vec::new()));
                entry.0 += mid;
                entry.1 += 1;
                entry.2.push((a, b));
            }
        }
    }

    let mut h_buckets: HashMap<i64, (f64, usize, Vec<(f64, f64)>)> = HashMap::new();
    h_segs.sort_by(|a, b| a.0.total_cmp(&b.0));
    for i in 0..h_segs.len() {
        for j in (i + 1)..h_segs.len() {
            let gap = h_segs[j].0 - h_segs[i].0;
            if gap > max_gap {
                break;
            }
            if h_segs[i].3 == h_segs[j].3 {
                continue;
            }
            let a = h_segs[i].1.max(h_segs[j].1);
            let b = h_segs[i].2.min(h_segs[j].2);
            if b - a >= min_overlap {
                let mid = 0.5 * (h_segs[i].0 + h_segs[j].0);
                let key = (mid * 4.0).round() as i64;
                let entry = h_buckets.entry(key).or_insert((0.0, 0, Vec::new()));
                entry.0 += mid;
                entry.1 += 1;
                entry.2.push((a, b));
            }
        }
    }

    let mut shared = 0.0_f64;
    let mut segs: Vec<[f64; 4]> = Vec::new();

    let mut v_keys: Vec<i64> = v_buckets.keys().copied().collect();
    v_keys.sort_unstable();
    for k in v_keys {
        if let Some((sum_x, cnt, mut ivs)) = v_buckets.remove(&k) {
            let avg_x = sum_x / (cnt.max(1) as f64);
            for (y0, y1) in merge_1d_intervals(&mut ivs) {
                if y1 - y0 >= min_overlap {
                    shared += y1 - y0;
                    segs.push([avg_x, y0, avg_x, y1]);
                }
            }
        }
    }

    let mut h_keys: Vec<i64> = h_buckets.keys().copied().collect();
    h_keys.sort_unstable();
    for k in h_keys {
        if let Some((sum_y, cnt, mut ivs)) = h_buckets.remove(&k) {
            let avg_y = sum_y / (cnt.max(1) as f64);
            for (x0, x1) in merge_1d_intervals(&mut ivs) {
                if x1 - x0 >= min_overlap {
                    shared += x1 - x0;
                    segs.push([x0, avg_y, x1, avg_y]);
                }
            }
        }
    }

    (shared, segs)
}

/// Inject a crisp red `<g id="common_line_cuts">` overlay into a rendered nesting SVG.
pub(crate) fn inject_common_line_svg_overlay(
    svg: String,
    segments: &[[f64; 4]],
    sheet_min_dim: f64,
) -> String {
    if segments.is_empty() {
        return svg;
    }
    let stroke_w = ((sheet_min_dim * 0.0015).max(0.8) * 1.9).max(1.8);
    let mut lines = String::with_capacity(segments.len() * 64);
    for &[x1, y1, x2, y2] in segments {
        lines.push_str(&format!(
            "\n    <line x1=\"{x1:.2}\" y1=\"{y1:.2}\" x2=\"{x2:.2}\" y2=\"{y2:.2}\"/>"
        ));
    }
    let group = format!(
        "\n  <g id=\"common_line_cuts\" stroke=\"#dc2626\" stroke-width=\"{stroke_w:.2}\" stroke-linecap=\"round\">{lines}\n  </g>\n"
    );
    if let Some(idx) = svg.rfind("</svg>") {
        let mut out = String::with_capacity(svg.len() + group.len());
        out.push_str(&svg[..idx]);
        out.push_str(&group);
        out.push_str(&svg[idx..]);
        out
    } else {
        svg
    }
}

/// Detect collinear axis-aligned straight outer edges of neighboring placed items
/// separated by `<= effective_separation + 0.35 mm` with at least `15 mm` overlap.
pub fn compute_shared_cut_length_mm(
    placements: &[Placement],
    outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
    effective_separation: f64,
) -> f64 {
    let max_gap = effective_separation.max(0.0) + 0.35;
    detect_shared_cut_segments(placements, outer_by_id, max_gap, 15.0).0
}

/// Detect collinear axis-aligned straight outer edges within a single sheet's `BinPlacement`s
/// (never matching edges across separate physical sheets).
pub fn compute_bin_shared_cut_length_mm(
    bin_placements: &[BinPlacement],
    outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
    effective_separation: f64,
) -> f64 {
    let as_placements: Vec<Placement> = bin_placements
        .iter()
        .filter(|bp| bp.nested_in_hole_of.is_none())
        .map(|bp| Placement {
            item_id: bp.item_id,
            x: bp.x,
            y: bp.y,
            rotation: bp.rotation,
            reflected: bp.reflected,
            ext_transform: bp.ext_transform,
            nested_in_hole_of: bp.nested_in_hole_of,
            bbox_x_min: 0.0,
            bbox_width: 0.0,
            net_area: 0.0,
        })
        .collect();
    compute_shared_cut_length_mm(&as_placements, outer_by_id, effective_separation)
}

/// Lexicographical `BinPackingWithLeftovers` comparator matching Desktop `is_better_nesting_output`:
/// returns `true` only when `cand` strictly beats `incumbent`.
pub fn is_better_nesting_output(cand: &NestingResult, incumbent: &NestingResult) -> bool {
    let cand_unplaced = cand
        .multi_bin_result
        .as_ref()
        .map(|mb| mb.unplaced_item_ids.len())
        .unwrap_or(0);
    let inc_unplaced = incumbent
        .multi_bin_result
        .as_ref()
        .map(|mb| mb.unplaced_item_ids.len())
        .unwrap_or(0);

    if cand_unplaced != inc_unplaced {
        return cand_unplaced < inc_unplaced;
    }
    if cand.placements.len() != incumbent.placements.len() {
        return cand.placements.len() > incumbent.placements.len();
    }
    if let (Some(cmb), Some(imb)) = (&cand.multi_bin_result, &incumbent.multi_bin_result) {
        if cmb.total_sheets != imb.total_sheets {
            return cmb.total_sheets < imb.total_sheets;
        }
        if (cmb.effective_sheets - imb.effective_sheets).abs() > 1e-4 {
            return cmb.effective_sheets < imb.effective_sheets;
        }
    }
    cand.strip_width + 1e-3 < incumbent.strip_width
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::nesting::{normalize_wasm_json, run_nesting_core, NestingConfig, OptimizationMode};
    use crate::pair_cluster::analyze_and_pair_items;

    #[test]
    fn wasm_rect_packer_solves_cabinet_with_paired_l_brackets_and_shared_cuts() {
        // Equivalent to Desktop `case3_multi_sheet_enclosure.json`
        let raw = r#"{
            "name": "wasm_case3_enclosure",
            "strip_height": 1220.0,
            "items": [
                {
                    "id": 0,
                    "demand": 6,
                    "allowed_orientations": [0.0, 90.0, 180.0, 270.0],
                    "shape": { "type": "simple_polygon", "data": [[0.0, 0.0], [780.0, 0.0], [780.0, 560.0], [0.0, 560.0]] }
                },
                {
                    "id": 1,
                    "demand": 8,
                    "allowed_orientations": [0.0, 90.0, 180.0, 270.0],
                    "shape": { "type": "simple_polygon", "data": [[0.0, 0.0], [780.0, 0.0], [780.0, 280.0], [0.0, 280.0]] }
                },
                {
                    "id": 2,
                    "demand": 12,
                    "allowed_orientations": [0.0, 90.0, 180.0, 270.0],
                    "shape": { "type": "simple_polygon", "data": [[0.0, 0.0], [320.0, 0.0], [320.0, 75.0], [85.0, 75.0], [85.0, 240.0], [0.0, 240.0]] }
                }
            ]
        }"#;

        let t0 = Instant::now();
        let norm = normalize_wasm_json(raw, Some(1.0), None, Some("auto")).unwrap();
        let cls = analyze_and_pair_items(
            &norm.json_v2,
            &norm.outer_by_id,
            &norm.hole_areas,
            &norm.demands_by_id,
            norm.sep as f32,
            true,
        )
        .unwrap();

        assert!(cls.ortho_area_ratio > 0.99);
        assert!(cls.effective_bbox_fill > 0.96);

        let mb_cfg = MultiBinConfig {
            max_sheet_width: 2440.0,
            max_sheet_height: 1220.0,
            sheets: None,
            allow_standard_fallback: None,
        };
        let out = pack_rectilinear_multi_sheet(
            &norm.demands_by_id,
            &cls,
            &norm.outer_by_id,
            &[],
            norm.orig_h,
            norm.sep,
            None,
            &mb_cfg,
            false,
            0.0,
            t0,
        )
        .expect("WASM rectilinear multi-sheet should succeed");

        assert_eq!(out.placements.len(), 26);
        assert!(out.placements.iter().all(|p| !p.reflected));
        let mb = out.multi_bin_result.unwrap();
        assert_eq!(mb.total_sheets, 2);
        assert!(mb.unplaced_item_ids.is_empty());
        assert!(out.strip_width < 4600.0, "got {:.2}", out.strip_width);
        assert!(mb.usable_remnant_width >= 300.0);
        assert!(out.shared_cut_length_mm.unwrap_or(0.0) > 1000.0);
        assert_eq!(out.paired_items_count, Some(12));
        assert!(out.utilization > 70.0 && out.utilization <= 100.0);

        // Also test via `run_nesting_core` with `enable_pre_pairing = Some(true)` vs `Some(false)`
        let cfg_paired = NestingConfig {
            time_limit: Some(2),
            seed: Some(42),
            use_early_termination: true,
            n_workers: 1,
            mode: Some(OptimizationMode::Quick),
            multi_bin: Some(mb_cfg.clone()),
            part_spacing: Some(3.0),
            sheet_margin: Some(5.0),
            rotation_mode: Some("auto".to_string()),
            enable_part_in_hole: Some(true),
            enable_hybrid_rect: Some(true),
            enable_pre_pairing: Some(true),
            enable_common_line: Some(false),
            common_line_kerf_mm: Some(0.0),
        };
        let res = run_nesting_core(raw, &cfg_paired).unwrap();
        assert_eq!(res.placements.len(), 26);
        assert_eq!(res.paired_items_count, Some(12));
        assert!(res.shared_cut_length_mm.unwrap_or(0.0) > 1000.0);
        assert!(res.placements.iter().all(|p| !p.reflected));
        // Sheet margin check: every placed item must respect sheet_margin = 5.0 on x >= 5.0
        for p in &res.placements {
            assert!(
                p.bbox_x_min >= 5.0 - 0.05,
                "bbox_x_min={} violated sheet_margin=5.0",
                p.bbox_x_min
            );
        }

        // Verify `enable_pre_pairing = Some(false)` disables pairing cleanly
        let cfg_unpaired = NestingConfig {
            enable_pre_pairing: Some(false),
            ..cfg_paired
        };
        let res_unpaired = run_nesting_core(raw, &cfg_unpaired).unwrap();
        assert_eq!(res_unpaired.placements.len(), 26);
        assert_eq!(res_unpaired.paired_items_count, None);
        assert!(res_unpaired.placements.iter().all(|p| !p.reflected));
    }

    #[test]
    fn is_better_nesting_output_enforces_lexicographical_monotonic_guard() {
        let make_res = |placed: usize, unplaced: usize, sheets: usize, eff: f64, width: f64| NestingResult {
            svg: String::new(),
            utilization: 80.0,
            strip_width: width,
            strip_height: 1510.0,
            placements: (0..placed)
                .map(|i| Placement {
                    item_id: i,
                    x: 0.0,
                    y: 0.0,
                    rotation: 0.0,
                    reflected: false,
                    ext_transform: true,
                    nested_in_hole_of: None,
                    bbox_x_min: 0.0,
                    bbox_width: 10.0,
                    net_area: 100.0,
                })
                .collect(),
            computation_time_secs: 0.1,
            multi_bin_result: Some(crate::nesting::MultiBinResult {
                bins: vec![],
                total_sheets: sheets,
                overall_utilization: 0.5,
                unplaced_item_ids: vec![0; unplaced],
                effective_sheets: eff,
                usable_remnant_width: 0.0,
                usable_remnant_height: 0.0,
                remnant_sheets_used: 0,
                remnant_area_mm2: 0.0,
                standard_area_mm2: 0.0,
            }),
            solver_used: None,
            paired_items_count: None,
            shared_cut_length_mm: None,
            common_line_enabled: None,
        };

        let base = make_res(310, 0, 1, 0.62, 1860.0);
        // Narrower strip strictly wins
        assert!(is_better_nesting_output(&make_res(310, 0, 1, 0.60, 1800.0), &base));
        // Wider strip MUST NOT replace incumbent
        assert!(!is_better_nesting_output(&make_res(310, 0, 1, 0.65, 1950.0), &base));
        // Equal result MUST NOT replace incumbent
        assert!(!is_better_nesting_output(&base, &base));
        // Fewer sheets beats narrower single-strip fallback
        assert!(is_better_nesting_output(&make_res(310, 0, 1, 0.90, 2700.0), &make_res(310, 0, 2, 1.1, 2600.0)));
        // Any unplaced item loses to 0 unplaced
        assert!(!is_better_nesting_output(&make_res(309, 1, 1, 0.50, 1500.0), &base));
    }

    #[test]
    fn wasm_shared_cut_length_excludes_cross_sheet_edges_at_zero_spacing() {
        let raw = r#"{
            "name": "wasm_cross_sheet_zero_sep",
            "strip_height": 120.0,
            "items": [{
                "id": 0,
                "demand": 2,
                "allowed_orientations": [0.0, 90.0, 180.0, 270.0],
                "shape": {
                    "type": "simple_polygon",
                    "data": [[0.0, 0.0], [100.0, 0.0], [100.0, 100.0], [0.0, 100.0]]
                }
            }]
        }"#;
        let cfg = NestingConfig {
            time_limit: Some(1),
            seed: Some(42),
            use_early_termination: true,
            n_workers: 1,
            mode: Some(OptimizationMode::Quick),
            multi_bin: Some(MultiBinConfig {
                max_sheet_width: 100.0,
                max_sheet_height: 120.0,
                sheets: None,
                allow_standard_fallback: None,
            }),
            part_spacing: Some(0.0),
            sheet_margin: Some(0.0),
            rotation_mode: Some("auto".to_string()),
            enable_part_in_hole: Some(false),
            enable_hybrid_rect: Some(true),
            enable_pre_pairing: Some(false),
            enable_common_line: Some(false),
            common_line_kerf_mm: Some(0.0),
        };
        let res = run_nesting_core(raw, &cfg).unwrap();
        let mb = res.multi_bin_result.unwrap();
        assert_eq!(mb.total_sheets, 2);
        assert_eq!(mb.bins[0].placed_items.len(), 1);
        assert_eq!(mb.bins[1].placed_items.len(), 1);
        assert_eq!(
            res.shared_cut_length_mm, None,
            "single parts on separate sheets must never report cross-sheet shared_cut_length_mm"
        );
    }

    #[test]
    fn wasm_selective_common_line_packs_eligible_at_zero_gap_and_pads_curved_parts_safely() {
        // 16 rectangular plates (150x100) + 4 D-shaped semicircular parts (60x60, ineligible for 0mm)
        let mut d_ring: Vec<[f64; 2]> = vec![[0.0, 0.0]];
        for i in 0..=20 {
            let a = -std::f64::consts::FRAC_PI_2
                + std::f64::consts::PI * (i as f64 / 20.0);
            d_ring.push([30.0 + 30.0 * a.cos(), 30.0 + 30.0 * a.sin()]);
        }
        d_ring.push([0.0, 60.0]);

        let raw = serde_json::json!({
            "name": "wasm_selective_co_edge",
            "strip_height": 500.0,
            "items": [
                {
                    "id": 0,
                    "demand": 16,
                    "shape": {
                        "type": "simple_polygon",
                        "data": [[0.0, 0.0], [150.0, 0.0], [150.0, 100.0], [0.0, 100.0]]
                    }
                },
                {
                    "id": 1,
                    "demand": 4,
                    "shape": {
                        "type": "simple_polygon",
                        "data": d_ring
                    }
                }
            ]
        })
        .to_string();

        let mb_cfg = MultiBinConfig {
            max_sheet_width: 1200.0,
            max_sheet_height: 500.0,
            sheets: None,
            allow_standard_fallback: None,
        };
        let cfg_off = NestingConfig {
            time_limit: Some(2),
            seed: Some(42),
            use_early_termination: true,
            n_workers: 1,
            mode: Some(OptimizationMode::Quick),
            multi_bin: Some(mb_cfg.clone()),
            part_spacing: Some(4.0),
            sheet_margin: Some(5.0),
            rotation_mode: Some("auto".to_string()),
            enable_part_in_hole: Some(true),
            enable_hybrid_rect: Some(true),
            enable_pre_pairing: Some(true),
            enable_common_line: Some(false),
            common_line_kerf_mm: Some(0.0),
        };
        let cfg_on = NestingConfig {
            enable_common_line: Some(true),
            common_line_kerf_mm: Some(0.0),
            ..cfg_off.clone()
        };

        let res_off = run_nesting_core(&raw, &cfg_off).unwrap();
        let res_on = run_nesting_core(&raw, &cfg_on).unwrap();

        assert_eq!(res_off.common_line_enabled, None);
        assert!(!res_off.svg.contains("id=\"common_line_cuts\""));

        assert_eq!(res_on.common_line_enabled, Some(true));
        assert_eq!(res_on.placements.len(), 20);
        assert!(res_on.placements.iter().all(|p| !p.reflected));
        assert!(
            res_on.strip_width < res_off.strip_width - 5.0,
            "Co-Edge ON ({:.2}mm) must be tighter than OFF ({:.2}mm)",
            res_on.strip_width,
            res_off.strip_width
        );
        assert!(res_on.shared_cut_length_mm.unwrap_or(0.0) > 1000.0);
        assert!(res_on.svg.contains("id=\"common_line_cuts\""));
        let mb_on = res_on.multi_bin_result.as_ref().unwrap();
        assert!(mb_on.bins[0]
            .svg_string
            .as_deref()
            .unwrap_or("")
            .contains("id=\"common_line_cuts\""));

        // Verify bounding-box non-overlap AND sheet_margin=5.0 AND full 4.0mm clearance around curved D-parts!
        let ring0 = vec![(0.0_f32, 0.0), (150.0, 0.0), (150.0, 100.0), (0.0, 100.0)];
        let ring1: Vec<(f32, f32)> = d_ring
            .iter()
            .map(|p| (p[0] as f32, p[1] as f32))
            .collect();
        let mut boxes: Vec<(usize, f64, f64, f64, f64)> = Vec::new();
        for p in &res_on.placements {
            let r = if p.item_id == 0 { &ring0 } else { &ring1 };
            let dt = DTransformation::new((p.rotation as f32).to_radians(), (p.x as f32, p.y as f32));
            let (_, x0, y0, w, h) = transform_ring_and_bbox(r, &dt);
            assert!(x0 >= 5.0 - 0.05 && x0 + w <= 1200.0 - 5.0 + 0.05);
            assert!(y0 >= 5.0 - 0.05 && y0 + h <= 500.0 - 5.0 + 0.05);
            boxes.push((p.item_id, x0, y0, x0 + w, y0 + h));
        }
        for i in 0..boxes.len() {
            for j in (i + 1)..boxes.len() {
                let (id_a, ax0, ay0, ax1, ay1) = boxes[i];
                let (id_b, bx0, by0, bx1, by1) = boxes[j];
                let ox = ax1.min(bx1) - ax0.max(bx0);
                let oy = ay1.min(by1) - ay0.max(by0);
                // Strictly zero area overlap even at 0mm common-line!
                assert!(
                    !(ox > 0.05 && oy > 0.05),
                    "area overlap between {} and {}: ox={:.3} oy={:.3}",
                    id_a,
                    id_b,
                    ox,
                    oy
                );
                // Any pair involving curved D-part (id == 1) MUST keep full 4.0mm clearance!
                if id_a == 1 || id_b == 1 {
                    let gx = (ax0.max(bx0) - ax1.min(bx1)).max(0.0);
                    let gy = (ay0.max(by0) - ay1.min(by1)).max(0.0);
                    let dist = gx.hypot(gy);
                    assert!(
                        dist >= 4.0 - 0.05,
                        "curved ineligible part violated 4.0mm clearance (dist={:.3})",
                        dist
                    );
                }
            }
        }
    }
}
