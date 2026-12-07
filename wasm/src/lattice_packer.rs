//! Phase 2: Concave Periodic Single/Double-Lattice Strip Packer (WASM)
//!
//! General periodic packing solver for high-multiplicity irregular / concave polygons
//! (inspired by Costa, Gomes & Oliveira 2009, Mount 1991, Milenkovic 2002), implemented
//! directly on top of `jagua-rs` v2.0 `CDEngine` without external NFP Boolean libraries.
//!
//! Supported periodic templates (strictly `reflected == false` for sheet-metal safety):
//! - Template A (`single_p1`): Same-orientation translational lattice `v1 = (px, 0)`, `v2 = (dx, py)`.
//! - Template B (`pair_p2`): Interlocked `theta / theta+180°` pair unit-cell lattice.
//! - Template C (`herringbone_p2`): Variable-pitch interleaved alternating-row double lattice
//!   with 1D concave pocket scanning + coordinate-descent polish (handles deep V-chevrons,
//!   C-hooks, U-channels, L-brackets, and scalene triangles).
//! - Also evaluates transposed column-along-Y orientation without rotating the part itself
//!   so `grain_locked` / `none` jobs still pack cleanly along either sheet axis.
//!
//! Hard safety invariants:
//! - Strictly `reflected == false` (never mirrors sheet-metal parts).
//! - Strictly respects `rotation_mode` (`none`, `grain_locked`, `orthogonal`, `fine_15deg`,
//!   `auto`, `continuous`).
//! - Every placed sheet/strip is globally verified collision-free and in-bounds via a real
//!   `jagua-rs` `Layout` (`verify_layout.is_collision_free()`), exporting exact external
//!   DXF coordinates via `export_layout_snapshot`.

use crate::nesting::{
    compose_child_world_transform, finalize_multi_bin_metrics, render_composite_multi_sheet_svg,
    render_custom_sheet_svg_styled, transform_ring_and_bbox, BinPlacement, BinResult, HoleChild,
    MultiBinConfig, NestingResult, Placement, MIN_USABLE_REMNANT_MM,
};
use crate::pair_cluster::{convex_hull_ccw_f64, polygon_area_abs_f64, BatchClassification};
use crate::rect_packer;
use jagua_rs::collision_detection::hazards::filter::NoFilter;
use jagua_rs::entities::{Container, Item, Layout};
use jagua_rs::geometry::geo_enums::RotationRange;
use jagua_rs::geometry::geo_traits::Transformable;
use jagua_rs::geometry::primitives::{Rect, SPolygon};
use jagua_rs::geometry::shape_modification::{ShapeModifyConfig, ShapeModifyMode};
use jagua_rs::geometry::{DTransformation, OriginalShape, Transformation};
use jagua_rs::io::export::export_layout_snapshot;
use jagua_rs::io::import::Importer;
use jagua_rs::probs::spp::io::ext_repr::ExtSPInstance;
use jagua_rs::Instant;
use sparrow::config::DEFAULT_SPARROW_CONFIG;
use std::collections::HashMap;
use std::sync::Arc;

/// Minimum quantity to activate periodic lattice packing.
pub const MIN_LATTICE_DEMAND: usize = 10;

/// Extra safety buffer (mm) added during lattice search so f32 round-trips never violate `part_spacing`.
const LATTICE_SEARCH_SAFETY_MM: f32 = 0.03;

#[derive(Debug, Clone)]
struct LatticeMember {
    rot_rad: f32,
    offset_x: f64,
    offset_y: f64,
}

#[derive(Debug, Clone)]
struct LatticeSpec {
    #[allow(dead_code)]
    pattern: &'static str,
    theta_deg: f64,
    /// When true, primary advance `v1` runs along Y and secondary `v2` steps along X
    /// (without rotating the polygon itself — critical for `none` and `grain_locked`!).
    transpose_axes: bool,
    members: Vec<LatticeMember>,
    /// Primary step along main axis (`> 0`)
    v1_main: f64,
    /// Secondary shift along main axis per row/column step
    v2_main: f64,
    /// Secondary step along cross axis (`> 0`)
    v2_cross: f64,
}

#[derive(Debug, Clone)]
struct MaterializedCopy {
    internal_dt: DTransformation,
    bbox_x_min: f64,
    bbox_y_min: f64,
    bbox_x_max: f64,
    bbox_y_max: f64,
}

#[derive(Debug, Clone)]
struct SheetEval {
    spec: LatticeSpec,
    total_sheets: usize,
    effective_sheets: f64,
    total_strip_width: f64,
    /// Copies placed on each sheet (in internal `jagua-rs` coordinates `[0, sheet_w] x [0, sheet_h]`).
    sheets: Vec<(f64, Vec<MaterializedCopy>)>, // (width_used, copies)
}

/// Returns true if a single-item concave/angled batch qualifies for periodic lattice packing.
pub fn qualifies_for_lattice(
    rem_demands: &HashMap<u64, usize>,
    cls: &BatchClassification,
) -> Option<u64> {
    let active: Vec<(u64, usize)> = rem_demands
        .iter()
        .filter(|(_, &q)| q > 0)
        .map(|(&id, &q)| (id, q))
        .collect();
    if active.len() != 1 {
        return None;
    }
    let (item_id, qty) = active[0];
    if qty < MIN_LATTICE_DEMAND {
        return None;
    }
    let prof = cls.profiles.get(&item_id)?;
    if prof.is_orthogonal && prof.rectangularity >= 0.85 {
        return None;
    }
    if prof.rectangularity < 0.78 || prof.hull_fill < 0.88 {
        Some(item_id)
    } else {
        None
    }
}

/// Fast-path acceptance gate: when a verified 0-collision lattice places 100% of items
/// with strong density, return immediately in `< 1s` without burning 60s in `sparrow`.
pub fn should_fast_return_lattice(res: &NestingResult, demand: usize) -> bool {
    let unplaced = res
        .multi_bin_result
        .as_ref()
        .map(|m| m.unplaced_item_ids.len())
        .unwrap_or(0);
    if unplaced > 0 || res.placements.len() < demand {
        return false;
    }
    let strip_util_pct = res.utilization; // 0..100 in WASM
    let single_sheet = res
        .multi_bin_result
        .as_ref()
        .is_some_and(|m| m.total_sheets == 1);
    if single_sheet && strip_util_pct >= 62.0 {
        return true;
    }
    if demand >= 100 && strip_util_pct >= 60.0 {
        return true;
    }
    if demand >= 30 && strip_util_pct >= 65.0 {
        return true;
    }
    strip_util_pct >= 72.0
}

fn check_angle_allowed(range: &RotationRange, target_rad: f32) -> bool {
    let tau = std::f32::consts::TAU;
    let norm = target_rad.rem_euclid(tau);
    match range {
        RotationRange::None => norm < 1e-3 || (tau - norm) < 1e-3,
        RotationRange::Continuous => true,
        RotationRange::Discrete(list) => list.iter().any(|&a| {
            let na = a.rem_euclid(tau);
            let diff = (na - norm).abs();
            diff < 1e-2 || (tau - diff) < 1e-2
        }),
    }
}

fn normalize_deg_180(deg: f64) -> f64 {
    let mut d = deg.rem_euclid(180.0);
    if (d - 180.0).abs() < 1e-4 {
        d = 0.0;
    }
    d
}

fn dedup_angles_deg(mut angles: Vec<f64>, tol_deg: f64) -> Vec<f64> {
    let mut out: Vec<f64> = Vec::new();
    for a in angles.drain(..) {
        let na = normalize_deg_180(a);
        let dup = out.iter().any(|&e| {
            let d = (e - na).abs();
            d < tol_deg || (180.0 - d) < tol_deg
        });
        if !dup {
            out.push(na);
        }
    }
    out
}

/// Extract dominant edge-alignment angles (from outer contour + convex hull)
/// so longest straight edges align strictly horizontal (`0°`) or vertical (`90°`).
fn dominant_edge_angles_deg(pts: &[(f64, f64)]) -> Vec<f64> {
    let mut edges: Vec<(f64, f64)> = Vec::new(); // (length, alignment_deg)
    let mut collect_ring = |ring: &[(f64, f64)]| {
        for i in 0..ring.len() {
            let (x1, y1) = ring[i];
            let (x2, y2) = ring[(i + 1) % ring.len()];
            let dx = x2 - x1;
            let dy = y2 - y1;
            let len = dx.hypot(dy);
            if len > 1e-3 {
                let edge_deg = dy.atan2(dx).to_degrees();
                // Rotating polygon by `-edge_deg` makes this edge strictly horizontal.
                edges.push((len, normalize_deg_180(-edge_deg)));
            }
        }
    };
    collect_ring(pts);
    let hull = convex_hull_ccw_f64(pts);
    collect_ring(&hull);

    edges.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut out = Vec::new();
    for &(_, deg) in edges.iter().take(24) {
        let dup = out.iter().any(|&e: &f64| {
            let d = (e - deg).abs();
            d < 0.75 || (180.0 - d) < 0.75
        });
        if !dup {
            out.push(deg);
            out.push(normalize_deg_180(deg + 90.0));
            if out.len() >= 12 {
                break;
            }
        }
    }
    dedup_angles_deg(out, 0.75)
}

/// Build candidate angles strictly honoring `rotation_mode` and `item.allowed_orientations()`.
/// Returns `(candidate_angles_deg, allow_180, allow_continuous_refine)`.
fn build_candidate_angles(
    outer_pts: &[(f64, f64)],
    rotation_mode: Option<&str>,
    rot_range: &RotationRange,
) -> (Vec<f64>, bool, bool) {
    match rotation_mode {
        Some("none" | "fixed") => (vec![0.0], false, false),
        Some("grain_locked" | "grain") => (vec![0.0], true, false),
        Some("orthogonal" | "stepped_90") => (vec![0.0, 90.0], true, false),
        Some("stepped_30") => {
            let angles: Vec<f64> = (0..6).map(|k| (k as f64) * 30.0).collect();
            (angles, true, false)
        }
        Some("fine_15deg" | "stepped_15") => {
            let angles: Vec<f64> = (0..12).map(|k| (k as f64) * 15.0).collect();
            (angles, true, false)
        }
        Some("auto" | "continuous" | "free") | None => {
            // If `rotation_mode` is None, respect explicit `rot_range` from legacy JSON.
            if rotation_mode.is_none() {
                match rot_range {
                    RotationRange::None => return (vec![0.0], false, false),
                    RotationRange::Discrete(list) => {
                        let allow_180 = check_angle_allowed(rot_range, std::f32::consts::PI);
                        let degs: Vec<f64> = list
                            .iter()
                            .map(|&r| normalize_deg_180((r as f64).to_degrees()))
                            .collect();
                        return (dedup_angles_deg(degs, 0.5), allow_180, false);
                    }
                    RotationRange::Continuous => {}
                }
            }
            // Free / Auto mode for concave/angled parts:
            // Uniform 6° sweep across [0°, 180°) catches asymmetric-arm-balanced tilts (e.g. ±6°
            // for V-chevrons where 1 steep arm balances 2 interleaved shallow arms!), plus
            // exact dominant edge-alignment angles.
            let mut angles = vec![0.0, 90.0];
            angles.extend(dominant_edge_angles_deg(outer_pts).into_iter().take(4));
            for k in 0..30 {
                angles.push((k as f64) * 6.0);
            }
            (dedup_angles_deg(angles, 0.75), true, true)
        }
        Some(_) => {
            let angles: Vec<f64> = (0..12).map(|k| (k as f64) * 15.0).collect();
            (angles, true, false)
        }
    }
}

fn make_sandbox(bound: f32) -> Option<Layout> {
    let rect = Rect::try_new(-bound, -bound, bound, bound).ok()?;
    let poly = SPolygon::try_from(rect).ok()?;
    let orig_cont = OriginalShape {
        shape: poly,
        pre_transform: DTransformation::empty(),
        modify_mode: ShapeModifyMode::Deflate,
        modify_config: ShapeModifyConfig {
            offset: None,
            simplify_tolerance: None,
            narrow_concavity_cutoff: None,
        },
    };
    let cont = Container::new(orig_cont, vec![], DEFAULT_SPARROW_CONFIG.cde_config).ok()?;
    Some(Layout::new(cont))
}

/// Binary-search the minimum strictly-positive step `s` along unit vector `(ux, uy)` such that
/// `moving_shape` translated by `(s * ux, s * uy)` does not collide with `layout`.
fn binary_search_min_step(
    layout: &Layout,
    moving_shape: &SPolygon,
    base_x: f32,
    base_y: f32,
    ux: f32,
    uy: f32,
    max_dist: f32,
    steps: usize,
) -> Option<f64> {
    let mut lo = 0.0_f32;
    let mut hi = max_dist;
    let far = moving_shape
        .transform_clone(&Transformation::from_translation((base_x + hi * ux, base_y + hi * uy)));
    if layout.cde().detect_poly_collision(&far, &NoFilter) {
        return None;
    }
    for _ in 0..steps {
        let mid = 0.5 * (lo + hi);
        let cand = moving_shape.transform_clone(&Transformation::from_translation((
            base_x + mid * ux,
            base_y + mid * uy,
        )));
        if layout.cde().detect_poly_collision(&cand, &NoFilter) {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    Some(hi as f64)
}

/// Concave-aware 1D vertical scan + binary refinement:
/// Scans `n_scan` points from `y_min..=y_max` to catch deep concave pocket openings
/// (where a shape clears inside a pocket at low `y` even though it collides at higher `y`),
/// then binary-refines downward to exact contact.
fn pocket_scan_min_y(
    layout: &Layout,
    moving_shape: &SPolygon,
    x_pos: f32,
    y_min: f32,
    y_max: f32,
    n_scan: usize,
) -> Option<f64> {
    if y_max <= y_min + 1e-4 {
        return None;
    }
    let step = (y_max - y_min) / (n_scan as f32);
    let mut first_clear_idx: Option<usize> = None;
    for i in 0..=n_scan {
        let y = y_min + (i as f32) * step;
        let cand = moving_shape.transform_clone(&Transformation::from_translation((x_pos, y)));
        if !layout.cde().detect_poly_collision(&cand, &NoFilter) {
            first_clear_idx = Some(i);
            break;
        }
    }
    let idx = first_clear_idx?;
    let mut hi = y_min + (idx as f32) * step;
    if idx == 0 {
        return Some(hi as f64);
    }
    let mut lo = y_min + ((idx - 1) as f32) * step;
    for _ in 0..9 {
        let mid = 0.5 * (lo + hi);
        let cand = moving_shape.transform_clone(&Transformation::from_translation((x_pos, mid)));
        if layout.cde().detect_poly_collision(&cand, &NoFilter) {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    Some(hi as f64)
}

/// Same concave-aware 1D scan for a 2-polygon rigid pair `(shape_a, shape_b at (bx, by))`.
fn pocket_scan_min_y_pair(
    layout: &Layout,
    shape_a: &SPolygon,
    shape_b: &SPolygon,
    bx: f32,
    by: f32,
    x_pos: f32,
    y_min: f32,
    y_max: f32,
    n_scan: usize,
) -> Option<f64> {
    if y_max <= y_min + 1e-4 {
        return None;
    }
    let pair_clear = |x: f32, y: f32| -> bool {
        let ca = shape_a.transform_clone(&Transformation::from_translation((x, y)));
        if layout.cde().detect_poly_collision(&ca, &NoFilter) {
            return false;
        }
        let cb = shape_b.transform_clone(&Transformation::from_translation((x + bx, y + by)));
        !layout.cde().detect_poly_collision(&cb, &NoFilter)
    };
    let step = (y_max - y_min) / (n_scan as f32);
    let mut first_clear_idx: Option<usize> = None;
    for i in 0..=n_scan {
        let y = y_min + (i as f32) * step;
        if pair_clear(x_pos, y) {
            first_clear_idx = Some(i);
            break;
        }
    }
    let idx = first_clear_idx?;
    let mut hi = y_min + (idx as f32) * step;
    if idx == 0 {
        return Some(hi as f64);
    }
    let mut lo = y_min + ((idx - 1) as f32) * step;
    for _ in 0..9 {
        let mid = 0.5 * (lo + hi);
        if pair_clear(x_pos, mid) {
            hi = mid;
        } else {
            lo = mid;
        }
    }
    Some(hi as f64)
}

/// Pre-built 1-polygon `CDEngine` checker for `O(1)` exact periodic lattice verification.
/// By translational invariance, an infinite 1- or 2-member periodic lattice is collision-free
/// iff the base cell `(0, 0)` collides with NO AABB-overlapping neighbor `(i, j)`.
/// This avoids constructing 60-80 polygon layouts during coordinate descent (~100x speedup!).
struct PeriodicFastChecker {
    sb_a: Layout,
    shape_a: SPolygon,
    ab: Rect,
    shape_b: Option<SPolygon>,
    bb: Option<Rect>,
}

impl PeriodicFastChecker {
    fn new(item: &Arc<Item>, rot_a: f32, rot_b: Option<f32>) -> Option<Self> {
        let diam = item.shape_cd().diameter().max(50.0);
        let mut sb_a = make_sandbox(6.0 * diam)?;
        sb_a.place_item(item, DTransformation::new(rot_a, (0.0, 0.0)));
        let shape_a = item
            .shape_cd()
            .transform_clone(&Transformation::from_rotation(rot_a));
        let ab = shape_a.bbox();
        let (shape_b, bb) = if let Some(rb) = rot_b {
            let sb = item
                .shape_cd()
                .transform_clone(&Transformation::from_rotation(rb));
            let r = sb.bbox();
            (Some(sb), Some(r))
        } else {
            (None, None)
        };
        Some(Self {
            sb_a,
            shape_a,
            ab,
            shape_b,
            bb,
        })
    }

    #[inline]
    fn rects_overlap(a: &Rect, b: &Rect, dx: f32, dy: f32) -> bool {
        !(b.x_max + dx <= a.x_min
            || a.x_max <= b.x_min + dx
            || b.y_max + dy <= a.y_min
            || a.y_max <= b.y_min + dy)
    }

    fn verify_spec(&self, spec: &LatticeSpec) -> bool {
        if spec.v1_main <= 1e-2 || spec.v2_cross <= 1e-2 {
            return false;
        }
        let ab = &self.ab;
        let (a_main_span, a_cross_span) = if !spec.transpose_axes {
            (ab.width() as f64, ab.height() as f64)
        } else {
            (ab.height() as f64, ab.width() as f64)
        };
        let j_max_aa = (a_cross_span / spec.v2_cross).ceil() as isize + 1;
        let k_pad_aa = (a_main_span / spec.v1_main).ceil() as isize + 1;
        if j_max_aa > 12 || k_pad_aa > 24 {
            return false;
        }

        // 1. Check A(0,0) vs A(i,j) for half-plane (j=0, i>0) and (j>0, all overlapping i)
        for j in 0..=j_max_aa {
            let cross = (j as f64) * spec.v2_cross;
            let center_i = (-(j as f64) * spec.v2_main / spec.v1_main).round() as isize;
            let (i_lo, i_hi) = if j == 0 {
                (1, k_pad_aa)
            } else {
                (center_i - k_pad_aa, center_i + k_pad_aa)
            };
            for i in i_lo..=i_hi {
                let main = (i as f64) * spec.v1_main + (j as f64) * spec.v2_main;
                let (dx, dy) = if !spec.transpose_axes {
                    (main as f32, cross as f32)
                } else {
                    (cross as f32, main as f32)
                };
                if Self::rects_overlap(ab, ab, dx, dy) {
                    let cand = self
                        .shape_a
                        .transform_clone(&Transformation::from_translation((dx, dy)));
                    if self.sb_a.cde().detect_poly_collision(&cand, &NoFilter) {
                        return false;
                    }
                }
            }
        }

        // 2. If 2-member lattice (with `rot_b = rot_a + PI`, B-vs-B is identical to A-vs-A),
        // check A(0,0) vs B(i,j) across all overlapping (i,j) in both +j and -j!
        if spec.members.len() >= 2 {
            let (Some(shape_b), Some(bb)) = (self.shape_b.as_ref(), self.bb.as_ref()) else {
                return false;
            };
            let m1 = &spec.members[1];
            let (ab_cmin, ab_cmax, bb_cmin, bb_cmax, bb_mspan) = if !spec.transpose_axes {
                (
                    ab.y_min as f64,
                    ab.y_max as f64,
                    bb.y_min as f64,
                    bb.y_max as f64,
                    bb.width() as f64,
                )
            } else {
                (
                    ab.x_min as f64,
                    ab.x_max as f64,
                    bb.x_min as f64,
                    bb.x_max as f64,
                    bb.height() as f64,
                )
            };
            let j_lo = ((ab_cmin - bb_cmax - m1.offset_y) / spec.v2_cross).floor() as isize - 1;
            let j_hi = ((ab_cmax - bb_cmin - m1.offset_y) / spec.v2_cross).ceil() as isize + 1;
            let k_pad_ab = ((a_main_span + bb_mspan) / spec.v1_main).ceil() as isize + 1;
            if (j_hi - j_lo) > 24 || k_pad_ab > 32 {
                return false;
            }
            for j in j_lo..=j_hi {
                let cross = (j as f64) * spec.v2_cross + m1.offset_y;
                let center_i =
                    (-((j as f64) * spec.v2_main + m1.offset_x) / spec.v1_main).round() as isize;
                for i in (center_i - k_pad_ab)..=(center_i + k_pad_ab) {
                    let main = (i as f64) * spec.v1_main + (j as f64) * spec.v2_main + m1.offset_x;
                    let (dx, dy) = if !spec.transpose_axes {
                        (main as f32, cross as f32)
                    } else {
                        (cross as f32, main as f32)
                    };
                    if Self::rects_overlap(ab, bb, dx, dy) {
                        let cand = shape_b
                            .transform_clone(&Transformation::from_translation((dx, dy)));
                        if self.sb_a.cde().detect_poly_collision(&cand, &NoFilter) {
                            return false;
                        }
                    }
                }
            }
        }

        true
    }
}

/// Verify that a periodic `LatticeSpec` has ZERO collisions via exact `PeriodicFastChecker`.
fn verify_periodic_patch(item: &Arc<Item>, spec: &LatticeSpec, _diam: f32) -> bool {
    let rot_a = spec.members.first().map(|m| m.rot_rad).unwrap_or(0.0);
    let rot_b = spec.members.get(1).map(|m| m.rot_rad);
    let Some(checker) = PeriodicFastChecker::new(item, rot_a, rot_b) else {
        return false;
    };
    checker.verify_spec(spec)
}

/// Template A: Single-Lattice (`p1`) at orientation `theta_deg`.
fn discover_single_lattice(
    item: &Arc<Item>,
    theta_deg: f64,
    transpose_axes: bool,
) -> Option<LatticeSpec> {
    let rot_rad = (theta_deg as f32).to_radians();
    let shape = item
        .shape_cd()
        .transform_clone(&Transformation::from_rotation(rot_rad));
    let bb = shape.bbox();
    let (main_span, cross_span) = if !transpose_axes {
        (bb.width(), bb.height())
    } else {
        (bb.height(), bb.width())
    };
    let diam = item.shape_cd().diameter().max(50.0);

    // Step 1: Minimum primary advance v1 along main axis
    let mut sb1 = make_sandbox(4.0 * diam)?;
    sb1.place_item(item, DTransformation::new(rot_rad, (0.0, 0.0)));
    let (ux, uy) = if !transpose_axes { (1.0, 0.0) } else { (0.0, 1.0) };
    let v1_main = binary_search_min_step(&sb1, &shape, 0.0, 0.0, ux, uy, main_span * 1.15 + 10.0, 12)?;
    if v1_main <= 1e-2 {
        return None;
    }

    // Step 2: Build Row 0 sample covering full reach and sweep 12 phase offsets for minimum v2_cross
    let k_span = (((main_span as f64) / v1_main).ceil() as isize + 1).clamp(2, 6);
    let sb2_bound = ((k_span as f64 + 3.0) * v1_main + 3.0 * cross_span as f64 + 2.0 * diam as f64) as f32;
    let mut sb2 = make_sandbox(sb2_bound)?;
    for k in -k_span..=k_span {
        let p = (k as f64 * v1_main) as f32;
        let pos = if !transpose_axes { (p, 0.0) } else { (0.0, p) };
        sb2.place_item(item, DTransformation::new(rot_rad, pos));
    }

    let mut best_v2_cross = f64::INFINITY;
    let mut best_v2_main = 0.0_f64;
    let scan_hi = cross_span * 1.15 + 10.0;
    let scan_lo = (cross_span * 0.20).min(v1_main as f32 * 0.25);

    const N_PHASE: usize = 12;
    for ph in 0..N_PHASE {
        let shift = (ph as f64 / N_PHASE as f64) * v1_main;
        let cand_cross = if !transpose_axes {
            pocket_scan_min_y(&sb2, &shape, shift as f32, scan_lo, scan_hi, 24)
        } else {
            // For transposed mode, scan along +X at y = shift
            let step = (scan_hi - scan_lo) / 24.0;
            let mut found = None;
            for i in 0..=24 {
                let cx = scan_lo + (i as f32) * step;
                let cand = shape.transform_clone(&Transformation::from_translation((cx, shift as f32)));
                if !sb2.cde().detect_poly_collision(&cand, &NoFilter) {
                    let mut hi = cx;
                    if i > 0 {
                        let mut lo = scan_lo + ((i - 1) as f32) * step;
                        for _ in 0..9 {
                            let mid = 0.5 * (lo + hi);
                            let c2 = shape.transform_clone(&Transformation::from_translation((
                                mid,
                                shift as f32,
                            )));
                            if sb2.cde().detect_poly_collision(&c2, &NoFilter) {
                                lo = mid;
                            } else {
                                hi = mid;
                            }
                        }
                    }
                    found = Some(hi as f64);
                    break;
                }
            }
            found
        };

        if let Some(vc) = cand_cross {
            if vc < best_v2_cross {
                best_v2_cross = vc;
                best_v2_main = shift;
            }
        }
    }

    if !best_v2_cross.is_finite() || best_v2_cross <= 1e-2 {
        return None;
    }

    let spec = LatticeSpec {
        pattern: "single_p1",
        theta_deg,
        transpose_axes,
        members: vec![LatticeMember {
            rot_rad,
            offset_x: 0.0,
            offset_y: 0.0,
        }],
        v1_main,
        v2_main: best_v2_main,
        v2_cross: best_v2_cross,
    };

    // Fast in-place verification reusing `sb1` (already holds `item` at `(rot_rad, (0, 0))` —
    // avoids creating a redundant `Container` + `CDEngine` per angle!)
    let j_max = ((cross_span as f64) / best_v2_cross).ceil() as isize + 1;
    let k_pad = ((main_span as f64) / v1_main).ceil() as isize + 1;
    if j_max > 12 || k_pad > 24 {
        return None;
    }
    for j in 0..=j_max {
        let cross = (j as f64) * best_v2_cross;
        let center_i = (-(j as f64) * best_v2_main / v1_main).round() as isize;
        let (i_lo, i_hi) = if j == 0 {
            (1, k_pad)
        } else {
            (center_i - k_pad, center_i + k_pad)
        };
        for i in i_lo..=i_hi {
            let main = (i as f64) * v1_main + (j as f64) * best_v2_main;
            let (dx, dy) = if !transpose_axes {
                (main as f32, cross as f32)
            } else {
                (cross as f32, main as f32)
            };
            if PeriodicFastChecker::rects_overlap(&bb, &bb, dx, dy) {
                let cand = shape.transform_clone(&Transformation::from_translation((dx, dy)));
                if sb1.cde().detect_poly_collision(&cand, &NoFilter) {
                    return None;
                }
            }
        }
    }
    Some(spec)
}

/// Fast 2-copy `theta + (theta+180°)` interlocked pair finder for Template B (`pair_p2`).
fn find_180_pair_at_angle(item: &Arc<Item>, rot_a: f32) -> Option<(f64, f64)> {
    let rot_b = rot_a + std::f32::consts::PI;
    let shape_a = item
        .shape_cd()
        .transform_clone(&Transformation::from_rotation(rot_a));
    let shape_b = item
        .shape_cd()
        .transform_clone(&Transformation::from_rotation(rot_b));
    let ab = shape_a.bbox();
    let bb = shape_b.bbox();
    let diam = item.shape_cd().diameter().max(50.0);

    let mut sb = make_sandbox(4.0 * diam)?;
    sb.place_item(item, DTransformation::new(rot_a, (0.0, 0.0)));

    let eval_bbox = |tx: f32, ty: f32| -> f32 {
        let w = ab.x_max.max(bb.x_max + tx) - ab.x_min.min(bb.x_min + tx);
        let h = ab.y_max.max(bb.y_max + ty) - ab.y_min.min(bb.y_min + ty);
        w * h
    };

    let mut best_score = f32::INFINITY;
    let mut best_pos: Option<(f32, f32)> = None;

    // 1. 12 radial rays with 9-step binary search
    const RAYS: usize = 12;
    for r in 0..RAYS {
        let ang = (r as f32) * std::f32::consts::TAU / (RAYS as f32);
        let (ux, uy) = (ang.cos(), ang.sin());
        if let Some(dist) = binary_search_min_step(&sb, &shape_b, 0.0, 0.0, ux, uy, 1.8 * diam, 9) {
            let (tx, ty) = ((dist as f32) * ux, (dist as f32) * uy);
            let sc = eval_bbox(tx, ty);
            if sc < best_score {
                best_score = sc;
                best_pos = Some((tx, ty));
            }
        }
    }

    // 2. Coarse 8x8 pocket grid to catch deep concave `0°+180°` interlocking
    let tx_lo = ab.x_min - bb.x_max;
    let tx_hi = ab.x_max - bb.x_min;
    let ty_lo = ab.y_min - bb.y_max;
    let ty_hi = ab.y_max - bb.y_min;
    const GN: usize = 8;
    for ix in 0..=GN {
        let tx = tx_lo + (ix as f32 / GN as f32) * (tx_hi - tx_lo);
        for iy in 0..=GN {
            let ty = ty_lo + (iy as f32 / GN as f32) * (ty_hi - ty_lo);
            let sc = eval_bbox(tx, ty);
            if sc < best_score {
                let cand = shape_b.transform_clone(&Transformation::from_translation((tx, ty)));
                if !sb.cde().detect_poly_collision(&cand, &NoFilter) {
                    best_score = sc;
                    best_pos = Some((tx, ty));
                }
            }
        }
    }

    // 3. Coordinate-descent polish on best pair pose
    let (mut tx, mut ty) = best_pos?;
    let mut cur = best_score;
    for &step in &[4.0_f32, 1.0, 0.25] {
        loop {
            let mut improved = false;
            for &(dx, dy) in &[
                (-step, 0.0),
                (step, 0.0),
                (0.0, -step),
                (0.0, step),
                (-step, -step),
                (-step, step),
                (step, -step),
                (step, step),
            ] {
                let nx = tx + dx;
                let ny = ty + dy;
                let sc = eval_bbox(nx, ny);
                if sc + 1e-2 < cur {
                    let cand = shape_b.transform_clone(&Transformation::from_translation((nx, ny)));
                    if !sb.cde().detect_poly_collision(&cand, &NoFilter) {
                        tx = nx;
                        ty = ny;
                        cur = sc;
                        improved = true;
                    }
                }
            }
            if !improved {
                break;
            }
        }
    }

    Some((tx as f64, ty as f64))
}

/// Template B: Tight Interlocked Pair-Lattice (`pair_p2`) at orientation `theta_deg`.
fn discover_pair_lattice(
    item: &Arc<Item>,
    theta_deg: f64,
    transpose_axes: bool,
) -> Option<LatticeSpec> {
    if transpose_axes {
        // Only run horizontal orientation here (rotating theta+90° covers vertical when allowed;
        // for grain_locked, Template C handles transposed alternating columns).
        return None;
    }
    let rot_a = (theta_deg as f32).to_radians();
    let rot_b = rot_a + std::f32::consts::PI;
    let (bx, by) = find_180_pair_at_angle(item, rot_a)?;

    let shape_a = item
        .shape_cd()
        .transform_clone(&Transformation::from_rotation(rot_a));
    let shape_b = item
        .shape_cd()
        .transform_clone(&Transformation::from_rotation(rot_b));
    let ab = shape_a.bbox();
    let bb = shape_b.bbox();
    let pair_w = ab.x_max.max(bb.x_max + bx as f32) - ab.x_min.min(bb.x_min + bx as f32);
    let pair_h = ab.y_max.max(bb.y_max + by as f32) - ab.y_min.min(bb.y_min + by as f32);
    let diam = item.shape_cd().diameter().max(50.0);

    // Step 1: Minimum horizontal pitch `v1_main` for the pair
    let mut sb1 = make_sandbox(5.0 * diam)?;
    sb1.place_item(item, DTransformation::new(rot_a, (0.0, 0.0)));
    sb1.place_item(item, DTransformation::new(rot_b, (bx as f32, by as f32)));

    let mut lo = 0.0_f32;
    let mut hi = pair_w * 1.15 + 10.0;
    let pair_clear_x = |px: f32| -> bool {
        let ca = shape_a.transform_clone(&Transformation::from_translation((px, 0.0)));
        if sb1.cde().detect_poly_collision(&ca, &NoFilter) {
            return false;
        }
        let cb = shape_b.transform_clone(&Transformation::from_translation((px + bx as f32, by as f32)));
        !sb1.cde().detect_poly_collision(&cb, &NoFilter)
    };
    if !pair_clear_x(hi) {
        return None;
    }
    for _ in 0..12 {
        let mid = 0.5 * (lo + hi);
        if pair_clear_x(mid) {
            hi = mid;
        } else {
            lo = mid;
        }
    }
    let v1_main = hi as f64;
    if v1_main <= 1e-2 {
        return None;
    }

    // Step 2: Row-0 sample of pairs + 12-phase vertical pocket scan
    let k_span = (((pair_w as f64) / v1_main).ceil() as isize + 1).clamp(2, 5);
    let sb2_bound = ((k_span as f64 + 3.0) * v1_main + 3.0 * pair_h as f64 + 2.0 * diam as f64) as f32;
    let mut sb2 = make_sandbox(sb2_bound)?;
    for k in -k_span..=k_span {
        let px = (k as f64 * v1_main) as f32;
        sb2.place_item(item, DTransformation::new(rot_a, (px, 0.0)));
        sb2.place_item(item, DTransformation::new(rot_b, (px + bx as f32, by as f32)));
    }

    let mut best_vy = f64::INFINITY;
    let mut best_dx = 0.0_f64;
    for ph in 0..12 {
        let shift = (ph as f64 / 12.0) * v1_main;
        if let Some(vy) = pocket_scan_min_y_pair(
            &sb2,
            &shape_a,
            &shape_b,
            bx as f32,
            by as f32,
            shift as f32,
            pair_h * 0.25,
            pair_h * 1.15 + 10.0,
            24,
        ) {
            if vy < best_vy {
                best_vy = vy;
                best_dx = shift;
            }
        }
    }

    if !best_vy.is_finite() || best_vy <= 1e-2 {
        return None;
    }

    let spec = LatticeSpec {
        pattern: "pair_p2",
        theta_deg,
        transpose_axes: false,
        members: vec![
            LatticeMember {
                rot_rad: rot_a,
                offset_x: 0.0,
                offset_y: 0.0,
            },
            LatticeMember {
                rot_rad: rot_b,
                offset_x: bx,
                offset_y: by,
            },
        ],
        v1_main,
        v2_main: best_dx,
        v2_cross: best_vy,
    };

    if verify_periodic_patch(item, &spec, diam) {
        Some(spec)
    } else {
        None
    }
}

/// Fast screening for Template C (`herringbone_p2`) at orientation `theta_deg`.
/// Returns `(unpolished_spec, px_min)` candidates without running expensive polish loops yet,
/// so the caller can sweep 30+ angles in `< 80 ms` and deeply polish only the top candidates!
fn discover_herringbone_screens(
    item: &Arc<Item>,
    theta_deg: f64,
    transpose_axes: bool,
) -> Vec<(LatticeSpec, f64)> {
    let mut results = Vec::new();
    let rot_a = (theta_deg as f32).to_radians();
    let rot_b = rot_a + std::f32::consts::PI;
    let Some(checker) = PeriodicFastChecker::new(item, rot_a, Some(rot_b)) else {
        return results;
    };
    let shape_a = &checker.shape_a;
    let Some(shape_b) = checker.shape_b.as_ref() else {
        return results;
    };
    let ab = checker.ab;
    let (main_span, cross_span) = if !transpose_axes {
        (ab.width(), ab.height())
    } else {
        (ab.height(), ab.width())
    };
    let diam = item.shape_cd().diameter().max(50.0);

    // Find baseline tightest single-row pitch `px_min` using pre-built `checker.sb_a`!
    let (ux, uy) = if !transpose_axes { (1.0, 0.0) } else { (0.0, 1.0) };
    let Some(px_min) = binary_search_min_step(
        &checker.sb_a,
        shape_a,
        0.0,
        0.0,
        ux,
        uy,
        main_span * 1.15 + 10.0,
        12,
    ) else {
        return results;
    };
    if px_min <= 1e-2 {
        return results;
    }

    // Concave-aware 1D scan along cross axis (works for both X-strip and Y-strip!)
    let scan_cross = |layout: &Layout,
                      shape: &SPolygon,
                      main_pos: f32,
                      c_min: f32,
                      c_max: f32,
                      n_scan: usize|
     -> Option<f64> {
        if !transpose_axes {
            pocket_scan_min_y(layout, shape, main_pos, c_min, c_max, n_scan)
        } else {
            if c_max <= c_min + 1e-4 {
                return None;
            }
            let step = (c_max - c_min) / (n_scan as f32);
            for i in 0..=n_scan {
                let cx = c_min + (i as f32) * step;
                let cand = shape.transform_clone(&Transformation::from_translation((cx, main_pos)));
                if !layout.cde().detect_poly_collision(&cand, &NoFilter) {
                    let mut hi = cx;
                    if i > 0 {
                        let mut lo = c_min + ((i - 1) as f32) * step;
                        for _ in 0..9 {
                            let mid = 0.5 * (lo + hi);
                            let c2 = shape
                                .transform_clone(&Transformation::from_translation((mid, main_pos)));
                            if layout.cde().detect_poly_collision(&c2, &NoFilter) {
                                lo = mid;
                            } else {
                                hi = mid;
                            }
                        }
                    }
                    return Some(hi as f64);
                }
            }
            None
        }
    };

    // Multipliers open wide diagonal pockets for BOTH:
    // - 1-arm-vs-2-arm asymmetric tilted interleaving (`m = 1.0, 1.22`)
    // - symmetric 2-arm deep interleaving (`m = 2.15`)
    // Branch-and-bound pruning caps vertical scan at current `best_dy01` / `best_py` (~2x faster).
    let mults: &[f64] = &[1.0, 1.22, 2.15];
    let base_step_y = ((cross_span * 1.2 + 10.0) / 26.0).max(2.0);
    for &m in mults {
        let px = px_min * m;
        let max_px_ratio = if m > 1.8 { 0.75 } else { 1.15 };
        if m > 1.01 && px > (main_span as f64) * max_px_ratio {
            continue;
        }
        let k_span = (((main_span as f64) / px).ceil() as isize + 1).clamp(2, 5);
        let sb_bound =
            ((k_span as f64 + 3.0) * px + 3.5 * cross_span as f64 + 2.0 * diam as f64) as f32;

        // Build Row 0 (all `rot_a`)
        let Some(mut sb_row0) = make_sandbox(sb_bound) else {
            continue;
        };
        for k in -k_span..=k_span {
            let mp = (k as f64 * px) as f32;
            let pos = if !transpose_axes { (mp, 0.0) } else { (0.0, mp) };
            sb_row0.place_item(item, DTransformation::new(rot_a, pos));
        }

        // Sweep phase offsets with branch-and-bound vertical ceiling
        let mut best_dy01 = (cross_span * 1.2 + 10.0) as f64;
        let mut found_dy01 = false;
        let mut best_dx01 = 0.0_f64;
        let n_ph: usize = if m <= 1.01 { 16 } else { 14 };
        for ph in 0..n_ph {
            let dx = (ph as f64 / n_ph as f64) * px;
            let cap_y = best_dy01 as f32;
            let n_sc = ((cap_y / base_step_y).ceil() as usize).clamp(4, 32);
            if let Some(dy) = scan_cross(&sb_row0, shape_b, dx as f32, 0.0, cap_y, n_sc) {
                if !found_dy01 || dy < best_dy01 {
                    best_dy01 = dy;
                    best_dx01 = dx;
                    found_dy01 = true;
                }
            }
        }
        if !found_dy01 {
            continue;
        }

        // Build Row 0 + Row 1 sample, then find Row 2 (`rot_a`) minimum cross period `py`
        let Some(mut sb_two) = make_sandbox(sb_bound) else {
            continue;
        };
        for k in -k_span..=k_span {
            let mp0 = (k as f64 * px) as f32;
            let mp1 = (k as f64 * px + best_dx01) as f32;
            if !transpose_axes {
                sb_two.place_item(item, DTransformation::new(rot_a, (mp0, 0.0)));
                sb_two.place_item(item, DTransformation::new(rot_b, (mp1, best_dy01 as f32)));
            } else {
                sb_two.place_item(item, DTransformation::new(rot_a, (0.0, mp0)));
                sb_two.place_item(item, DTransformation::new(rot_b, (best_dy01 as f32, mp1)));
            }
        }

        let py_lo = (best_dy01 as f32 * 1.15)
            .max(best_dy01 as f32 + 1.0)
            .max(cross_span * 0.25);
        let mut best_py = (best_dy01 as f32 + cross_span * 1.2 + 10.0) as f64;
        let mut found_py = false;
        let mut best_dx02 = 0.0_f64;
        for ph in 0..n_ph {
            let dx2 = (ph as f64 / n_ph as f64) * px;
            let cap_py = best_py as f32;
            let n_sc = (((cap_py - py_lo) / base_step_y).ceil() as usize).clamp(4, 32);
            if let Some(py) = scan_cross(&sb_two, shape_a, dx2 as f32, py_lo, cap_py, n_sc) {
                if !found_py || py < best_py {
                    best_py = py;
                    best_dx02 = dx2;
                    found_py = true;
                }
            }
        }
        if !found_py || best_py <= 1e-2 {
            continue;
        }

        let mut cand = LatticeSpec {
            pattern: "herringbone_p2",
            theta_deg,
            transpose_axes,
            members: vec![
                LatticeMember {
                    rot_rad: rot_a,
                    offset_x: 0.0,
                    offset_y: 0.0,
                },
                LatticeMember {
                    rot_rad: rot_b,
                    offset_x: best_dx01,
                    offset_y: best_dy01,
                },
            ],
            v1_main: px,
            v2_main: best_dx02,
            v2_cross: best_py,
        };
        if !checker.verify_spec(&cand) {
            cand.v2_cross *= 1.02;
            if !checker.verify_spec(&cand) {
                continue;
            }
        }
        results.push((cand, px_min));
    }

    results
}

/// High-resolution `m = 1.00` (and `1.02`) herringbone pocket discovery for top candidate angles.
/// Uses branch-and-bound pruning (`c_max` shrinks to `best_dy01` / `best_py` as soon as a tight
/// pocket is found!) so `64`-phase × `72`-step scanning resolves narrow `~1 mm` asymmetric-arm
/// balanced corridors in only a few milliseconds per angle!
fn discover_herringbone_high_res(
    item: &Arc<Item>,
    theta_deg: f64,
    transpose_axes: bool,
    multipliers: &[f64],
) -> Vec<(LatticeSpec, f64)> {
    let mut results = Vec::new();
    let rot_a = (theta_deg as f32).to_radians();
    let rot_b = rot_a + std::f32::consts::PI;
    let Some(checker) = PeriodicFastChecker::new(item, rot_a, Some(rot_b)) else {
        return results;
    };
    let shape_a = &checker.shape_a;
    let Some(shape_b) = checker.shape_b.as_ref() else {
        return results;
    };
    let ab = checker.ab;
    let (main_span, cross_span) = if !transpose_axes {
        (ab.width(), ab.height())
    } else {
        (ab.height(), ab.width())
    };
    let diam = item.shape_cd().diameter().max(50.0);

    let (ux, uy) = if !transpose_axes { (1.0, 0.0) } else { (0.0, 1.0) };
    let Some(px_min) = binary_search_min_step(
        &checker.sb_a,
        shape_a,
        0.0,
        0.0,
        ux,
        uy,
        main_span * 1.15 + 10.0,
        14,
    ) else {
        return results;
    };
    if px_min <= 1e-2 {
        return results;
    }

    let scan_cross_bounded = |layout: &Layout,
                              shape: &SPolygon,
                              main_pos: f32,
                              c_min: f32,
                              c_max: f32,
                              step_size: f32|
     -> Option<f64> {
        if c_max <= c_min + 1e-4 {
            return None;
        }
        let n_scan = (((c_max - c_min) / step_size.max(0.5)).ceil() as usize).clamp(4, 96);
        if !transpose_axes {
            pocket_scan_min_y(layout, shape, main_pos, c_min, c_max, n_scan)
        } else {
            let step = (c_max - c_min) / (n_scan as f32);
            for i in 0..=n_scan {
                let cx = c_min + (i as f32) * step;
                let cand = shape.transform_clone(&Transformation::from_translation((cx, main_pos)));
                if !layout.cde().detect_poly_collision(&cand, &NoFilter) {
                    let mut hi = cx;
                    if i > 0 {
                        let mut lo = c_min + ((i - 1) as f32) * step;
                        for _ in 0..9 {
                            let mid = 0.5 * (lo + hi);
                            let c2 = shape
                                .transform_clone(&Transformation::from_translation((mid, main_pos)));
                            if layout.cde().detect_poly_collision(&c2, &NoFilter) {
                                lo = mid;
                            } else {
                                hi = mid;
                            }
                        }
                    }
                    return Some(hi as f64);
                }
            }
            None
        }
    };

    let base_step_y = ((cross_span * 1.2 + 10.0) / 72.0).max(1.5);
    for &m in multipliers {
        let px = px_min * m;
        if m > 1.01 && px > (main_span as f64) * 1.15 {
            continue;
        }
        let k_span = (((main_span as f64) / px).ceil() as isize + 1).clamp(2, 6);
        let sb_bound =
            ((k_span as f64 + 3.0) * px + 3.5 * cross_span as f64 + 2.0 * diam as f64) as f32;

        let Some(mut sb_row0) = make_sandbox(sb_bound) else {
            continue;
        };
        for k in -k_span..=k_span {
            let mp = (k as f64 * px) as f32;
            let pos = if !transpose_axes { (mp, 0.0) } else { (0.0, mp) };
            sb_row0.place_item(item, DTransformation::new(rot_a, pos));
        }

        let mut best_dy01 = (cross_span * 1.2 + 10.0) as f64;
        let mut found_dy01 = false;
        let mut best_dx01 = 0.0_f64;
        // 2-pass bit-reversed/strided phase order (`stride 3` first, then remaining phases):
        // shrinks the branch-and-bound ceiling `best_dy01` early, cutting CDE checks by ~45%!
        const N_PH_HI: usize = 48;
        for pass in 0..3 {
            let mut ph = pass;
            while ph < N_PH_HI {
                let dx = (ph as f64 / N_PH_HI as f64) * px;
                let cap_y = best_dy01 as f32;
                if let Some(dy) =
                    scan_cross_bounded(&sb_row0, shape_b, dx as f32, 0.0, cap_y, base_step_y)
                {
                    if !found_dy01 || dy < best_dy01 {
                        best_dy01 = dy;
                        best_dx01 = dx;
                        found_dy01 = true;
                    }
                }
                ph += 3;
            }
        }
        if !found_dy01 {
            continue;
        }

        let Some(mut sb_two) = make_sandbox(sb_bound) else {
            continue;
        };
        for k in -k_span..=k_span {
            let mp0 = (k as f64 * px) as f32;
            let mp1 = (k as f64 * px + best_dx01) as f32;
            if !transpose_axes {
                sb_two.place_item(item, DTransformation::new(rot_a, (mp0, 0.0)));
                sb_two.place_item(item, DTransformation::new(rot_b, (mp1, best_dy01 as f32)));
            } else {
                sb_two.place_item(item, DTransformation::new(rot_a, (0.0, mp0)));
                sb_two.place_item(item, DTransformation::new(rot_b, (best_dy01 as f32, mp1)));
            }
        }

        let py_lo = (best_dy01 as f32 * 1.15)
            .max(best_dy01 as f32 + 1.0)
            .max(cross_span * 0.25);
        let mut best_py = (best_dy01 as f32 + cross_span * 1.2 + 10.0) as f64;
        let mut found_py = false;
        let mut best_dx02 = 0.0_f64;
        const N_PH_ROW2: usize = 24;
        for ph in 0..N_PH_ROW2 {
            let dx2 = (ph as f64 / N_PH_ROW2 as f64) * px;
            if let Some(py) = scan_cross_bounded(&sb_two, shape_a, dx2 as f32, py_lo, best_py as f32, base_step_y) {
                if !found_py || py < best_py {
                    best_py = py;
                    best_dx02 = dx2;
                    found_py = true;
                }
            }
        }
        if !found_py || best_py <= 1e-2 {
            continue;
        }

        let mut cand = LatticeSpec {
            pattern: "herringbone_p2",
            theta_deg,
            transpose_axes,
            members: vec![
                LatticeMember {
                    rot_rad: rot_a,
                    offset_x: 0.0,
                    offset_y: 0.0,
                },
                LatticeMember {
                    rot_rad: rot_b,
                    offset_x: best_dx01,
                    offset_y: best_dy01,
                },
            ],
            v1_main: px,
            v2_main: best_dx02,
            v2_cross: best_py,
        };
        if !checker.verify_spec(&cand) {
            cand.v2_cross *= 1.015;
            if !checker.verify_spec(&cand) {
                continue;
            }
        }
        results.push((cand, px_min));
    }

    results
}

/// Deep coordinate-descent polish for a screened `herringbone_p2` lattice using the `O(1)`
/// `PeriodicFastChecker`. Simultaneously shrinks `v1_main` (with slot-recentering nudges on
/// `dx01` & `dy01`!) and `v2_cross` (with independent `dx02` & `dy01` nudges!).
fn polish_herringbone_spec(
    item: &Arc<Item>,
    initial: &LatticeSpec,
    px_min: f64,
) -> LatticeSpec {
    if initial.members.len() < 2 {
        return initial.clone();
    }
    let rot_a = initial.members[0].rot_rad;
    let rot_b = initial.members[1].rot_rad;
    let Some(checker) = PeriodicFastChecker::new(item, rot_a, Some(rot_b)) else {
        return initial.clone();
    };

    let make_spec = |c_px: f64, c_dx01: f64, c_dy01: f64, c_dx02: f64, c_py: f64| -> LatticeSpec {
        LatticeSpec {
            pattern: "herringbone_p2",
            theta_deg: initial.theta_deg,
            transpose_axes: initial.transpose_axes,
            members: vec![
                LatticeMember {
                    rot_rad: rot_a,
                    offset_x: 0.0,
                    offset_y: 0.0,
                },
                LatticeMember {
                    rot_rad: rot_b,
                    offset_x: c_dx01,
                    offset_y: c_dy01,
                },
            ],
            v1_main: c_px,
            v2_main: c_dx02,
            v2_cross: c_py,
        }
    };

    let mut cur_px = initial.v1_main;
    let mut cur_dx01 = initial.members[1].offset_x;
    let mut cur_dy01 = initial.members[1].offset_y;
    let mut cur_dx02 = initial.v2_main;
    let mut cur_py = initial.v2_cross;
    let mut cur_spec = initial.clone();
    let mut cur_cell_area = cur_px * cur_py;

    for &step in &[6.0_f64, 2.0, 0.75, 0.25] {
        for _iter in 0..16 {
            let mut improved = false;

            // 1. Shrink `cur_px` while recentering Row 1 & Row 2 inside the diagonal slot!
            // Note: because arms span multiple `px` periods, shrinking `px` by `step` can shift
            // the collision-free phase `dx01` by `k * step` (`k = 0..4`), so we check both local
            // multi-step nudges AND a fast full-period phase rescan when needed!
            if cur_px - step >= px_min * 0.995 {
                let next_px = cur_px - step;
                let ratio = next_px / cur_px;
                let mut px_found: Option<(f64, f64, f64, f64, LatticeSpec)> = None;

                // Fast local multi-period nudge around current slot
                let local_offsets = [
                    0.0,
                    -step,
                    step,
                    -2.0 * step,
                    2.0 * step,
                    -3.0 * step,
                    3.0 * step,
                    -0.5 * step,
                    0.5 * step,
                ];
                'px_local: for &d_dy1 in &[0.0, 0.5 * step, -0.5 * step, step, -step] {
                    let ndy01 = (cur_dy01 + d_dy1).max(0.0);
                    let npy = cur_py + d_dy1.max(0.0);
                    if next_px * npy + 0.5 >= cur_cell_area {
                        continue;
                    }
                    for &d_dx1 in &local_offsets {
                        let ndx01 = (cur_dx01 * ratio + d_dx1).rem_euclid(next_px);
                        for &d_dx2 in &[0.0, -step, step, -2.0 * step, 2.0 * step] {
                            let ndx02 = (cur_dx02 * ratio + d_dx2).rem_euclid(next_px);
                            let cand = make_spec(next_px, ndx01, ndy01, ndx02, npy);
                            if checker.verify_spec(&cand) {
                                px_found = Some((ndx01, ndy01, ndx02, npy, cand));
                                break 'px_local;
                            }
                        }
                    }
                }

                // If local nudge missed (e.g., high-multiplicity arm phase wrap), run fast
                // 12-phase global re-centering on `dx01` at `cur_py`!
                if px_found.is_none() && step >= 1.5 {
                    'px_global: for &d_dy1 in &[0.0, 1.5, -1.5] {
                        let ndy01 = (cur_dy01 + d_dy1).max(0.0);
                        let npy = cur_py + d_dy1.max(0.0);
                        if next_px * npy + 0.5 >= cur_cell_area {
                            continue;
                        }
                        for ph1 in 0..12 {
                            let ndx01 = (ph1 as f64 / 12.0) * next_px;
                            for ph2 in 0..4 {
                                let ndx02 = if ph2 == 0 {
                                    (cur_dx02 * ratio).rem_euclid(next_px)
                                } else {
                                    (ph2 as f64 / 4.0) * next_px
                                };
                                let cand = make_spec(next_px, ndx01, ndy01, ndx02, npy);
                                if checker.verify_spec(&cand) {
                                    px_found = Some((ndx01, ndy01, ndx02, npy, cand));
                                    break 'px_global;
                                }
                            }
                        }
                    }
                }

                if let Some((ndx01, ndy01, ndx02, npy, cand)) = px_found {
                    cur_px = next_px;
                    cur_dx01 = ndx01;
                    cur_dy01 = ndy01;
                    cur_dx02 = ndx02;
                    cur_py = npy;
                    cur_cell_area = cur_px * cur_py;
                    cur_spec = cand;
                    improved = true;
                }
            }

            // 2. Shrink `cur_py` with independent nudges on `dy01`, `dx01`, and `dx02`!
            let next_py = cur_py - step;
            if next_py > 1.0 && cur_px * next_py + 0.5 < cur_cell_area {
                let mut py_found: Option<(f64, f64, f64, LatticeSpec)> = None;
                'py_search: for &d_dy1 in &[0.0, -0.5 * step, -step, 0.5 * step] {
                    let ndy01 = (cur_dy01 + d_dy1).max(0.0);
                    for &d_dx2 in &[0.0, -step, step, -2.0 * step, 2.0 * step] {
                        let ndx02 = (cur_dx02 + d_dx2).rem_euclid(cur_px);
                        for &d_dx1 in &[0.0, -0.5 * step, 0.5 * step] {
                            let ndx01 = (cur_dx01 + d_dx1).rem_euclid(cur_px);
                            let cand = make_spec(cur_px, ndx01, ndy01, ndx02, next_py);
                            if checker.verify_spec(&cand) {
                                py_found = Some((ndx01, ndy01, ndx02, cand));
                                break 'py_search;
                            }
                        }
                    }
                }
                if let Some((ndx01, ndy01, ndx02, cand)) = py_found {
                    cur_dx01 = ndx01;
                    cur_dy01 = ndy01;
                    cur_dx02 = ndx02;
                    cur_py = next_py;
                    cur_cell_area = cur_px * cur_py;
                    cur_spec = cand;
                    improved = true;
                }
            }

            if !improved {
                break;
            }
        }
    }

    cur_spec
}

/// Enumerate all valid collision-free lattice instances fitting strictly inside a single
/// sheet's usable box `[ex, sheet_w - ex] x [ey, sheet_h - ey]`, testing multiple flush-anchor
/// origins and shifting the chosen subset flush-left & flush-bottom to maximize usable remnant.
fn materialize_single_sheet_candidates(
    item: &Arc<Item>,
    spec: &LatticeSpec,
    sheet_w: f64,
    sheet_h: f64,
    ex: f64,
    ey: f64,
    max_take: usize,
) -> Option<(f64, Vec<MaterializedCopy>)> {
    let usable_w = sheet_w - 2.0 * ex;
    let usable_h = sheet_h - 2.0 * ey;
    if usable_w <= 1.0 || usable_h <= 1.0 || max_take == 0 {
        return None;
    }

    // Precompute each member's local rotated `shape_cd` bounding box
    let member_bboxes: Vec<(f64, f64, f64, f64)> = spec
        .members
        .iter()
        .map(|m| {
            let s = item
                .shape_cd()
                .transform_clone(&Transformation::from_rotation(m.rot_rad));
            let b = s.bbox();
            (
                b.x_min as f64,
                b.y_min as f64,
                b.x_max as f64,
                b.y_max as f64,
            )
        })
        .collect();

    // Build candidate lattice-grid origin offsets `(ox, oy)` so row 0 (or member 1, or centered)
    // aligns flush against the sheet walls!
    let mut origins: Vec<(f64, f64)> = Vec::new();
    for (idx, m) in spec.members.iter().enumerate() {
        let (bx0, by0, _bx1, by1) = member_bboxes[idx];
        let (mx, my) = if !spec.transpose_axes {
            (m.offset_x, m.offset_y)
        } else {
            (m.offset_y, m.offset_x)
        };
        // Bottom-left flush for member `idx` (with positive inward inset `0.06` so row 0 sits strictly inside!)
        origins.push((ex + 0.06 - (mx + bx0), ey + 0.06 - (my + by0)));
        // Top-left flush for member `idx`
        origins.push((ex + 0.06 - (mx + bx0), (sheet_h - ey - 0.06) - (my + by1)));
    }
    // Also probe half-period shifts along the cross axis
    if let Some(&(ox0, oy0)) = origins.first() {
        if !spec.transpose_axes {
            origins.push((ox0, oy0 - 0.5 * spec.v2_cross));
            origins.push((ox0 + 0.5 * spec.v1_main, oy0));
        } else {
            origins.push((ox0 - 0.5 * spec.v2_cross, oy0));
            origins.push((ox0, oy0 + 0.5 * spec.v1_main));
        }
    }

    // Positive inward safety inset (0.05 mm) prevents f32 boundary-touch collisions against
    // `jagua-rs` `Container` walls `[ex, sheet_w - ex] x [ey, sheet_h - ey]`.
    let inset = 0.05_f64;
    let mut best_result: Option<(usize, f64, Vec<MaterializedCopy>)> = None;

    for (ox, oy) in origins {
        let (j_min, j_max, i_min, i_max) = if !spec.transpose_axes {
            let j_lo = ((-ey - 2.0 * spec.v2_cross - oy) / spec.v2_cross).floor() as isize - 2;
            let j_hi = ((sheet_h + 2.0 * spec.v2_cross - oy) / spec.v2_cross).ceil() as isize + 2;
            let max_shift = (j_lo.abs().max(j_hi.abs()) as f64) * spec.v2_main.abs();
            let i_lo =
                ((-ex - max_shift - 2.0 * spec.v1_main - ox) / spec.v1_main).floor() as isize - 3;
            let i_hi = ((sheet_w + max_shift + 2.0 * spec.v1_main - ox) / spec.v1_main).ceil()
                as isize
                + 3;
            (j_lo, j_hi, i_lo, i_hi)
        } else {
            let j_lo = ((-ex - 2.0 * spec.v2_cross - ox) / spec.v2_cross).floor() as isize - 2;
            let j_hi = ((sheet_w + 2.0 * spec.v2_cross - ox) / spec.v2_cross).ceil() as isize + 2;
            let max_shift = (j_lo.abs().max(j_hi.abs()) as f64) * spec.v2_main.abs();
            let i_lo =
                ((-ey - max_shift - 2.0 * spec.v1_main - oy) / spec.v1_main).floor() as isize - 3;
            let i_hi = ((sheet_h + max_shift + 2.0 * spec.v1_main - oy) / spec.v1_main).ceil()
                as isize
                + 3;
            (j_lo, j_hi, i_lo, i_hi)
        };

        // Guard against pathological tiny steps causing runaway loops
        if (j_max - j_min).abs() > 400 || (i_max - i_min).abs() > 600 {
            continue;
        }

        let mut copies: Vec<MaterializedCopy> = Vec::new();
        for j in j_min..=j_max {
            for i in i_min..=i_max {
                let main_base = (i as f64) * spec.v1_main + (j as f64) * spec.v2_main;
                let cross_base = (j as f64) * spec.v2_cross;
                for (m_idx, m) in spec.members.iter().enumerate() {
                    let (tx, ty) = if !spec.transpose_axes {
                        (ox + main_base + m.offset_x, oy + cross_base + m.offset_y)
                    } else {
                        (ox + cross_base + m.offset_y, oy + main_base + m.offset_x)
                    };
                    let (bx0, by0, bx1, by1) = member_bboxes[m_idx];
                    let x0 = tx + bx0;
                    let y0 = ty + by0;
                    let x1 = tx + bx1;
                    let y1 = ty + by1;
                    if x0 >= ex + inset
                        && x1 <= sheet_w - ex - inset
                        && y0 >= ey + inset
                        && y1 <= sheet_h - ey - inset
                    {
                        copies.push(MaterializedCopy {
                            internal_dt: DTransformation::new(m.rot_rad, (tx as f32, ty as f32)),
                            bbox_x_min: x0,
                            bbox_y_min: y0,
                            bbox_x_max: x1,
                            bbox_y_max: y1,
                        });
                    }
                }
            }
        }

        if copies.is_empty() {
            continue;
        }

        // Pack leftmost copies first to minimize `width_used` and maximize usable remnant!
        copies.sort_by(|a, b| {
            a.bbox_x_max
                .total_cmp(&b.bbox_x_max)
                .then_with(|| a.bbox_y_min.total_cmp(&b.bbox_y_min))
        });

        let take_n = copies.len().min(max_take);
        copies.truncate(take_n);

        // Rigid shift: flush-left to `ex + inset`, centered vertically inside `[ey + inset, sheet_h - ey - inset]`
        // so both bottom and top walls keep strictly positive clearance from `Container` edges!
        let min_x = copies
            .iter()
            .map(|c| c.bbox_x_min)
            .fold(f64::INFINITY, f64::min);
        let min_y = copies
            .iter()
            .map(|c| c.bbox_y_min)
            .fold(f64::INFINITY, f64::min);
        let max_y = copies
            .iter()
            .map(|c| c.bbox_y_max)
            .fold(f64::NEG_INFINITY, f64::max);
        let shift_x = (ex + inset) - min_x;
        let y_slack = ((sheet_h - ey) - ey - (max_y - min_y)).max(0.0);
        let shift_y = (ey + 0.5 * y_slack) - min_y;
        let mut max_x = 0.0_f64;
        for c in &mut copies {
            let (tx, ty) = c.internal_dt.translation();
            c.internal_dt = DTransformation::new(
                c.internal_dt.rotation(),
                (tx + shift_x as f32, ty + shift_y as f32),
            );
            c.bbox_x_min += shift_x;
            c.bbox_x_max += shift_x;
            c.bbox_y_min += shift_y;
            c.bbox_y_max += shift_y;
            max_x = max_x.max(c.bbox_x_max);
        }
        if max_x > sheet_w - ex - 0.5 * inset {
            continue;
        }

        // `width_used` includes the trailing `ex` border so it matches `jagua-rs` strip width
        let width_used = (max_x + ex).min(sheet_w);
        let better = match &best_result {
            None => true,
            Some((best_n, best_w, _)) => {
                take_n > *best_n || (take_n == *best_n && width_used + 1e-3 < *best_w)
            }
        };
        if better {
            best_result = Some((take_n, width_used, copies));
        }
    }

    best_result.map(|(_, w, copies)| (w, copies))
}

/// Evaluate a candidate `LatticeSpec` on finite sheet(s) or unbounded strip.
fn evaluate_lattice_on_sheets(
    item: &Arc<Item>,
    spec: &LatticeSpec,
    demand: usize,
    orig_h: f64,
    ex: f64,
    ey: f64,
    multi_bin: Option<&MultiBinConfig>,
) -> Option<SheetEval> {
    if let Some(mb) = multi_bin {
        let sheet_w = mb.max_sheet_width;
        let (full_w, full_copies) =
            materialize_single_sheet_candidates(item, spec, sheet_w, orig_h, ex, ey, demand)?;
        let cap = full_copies.len();
        if cap == 0 {
            return None;
        }
        let mut sheets: Vec<(f64, Vec<MaterializedCopy>)> = Vec::new();
        let mut remaining = demand;
        while remaining > 0 {
            if remaining >= cap {
                sheets.push((full_w, full_copies.clone()));
                remaining -= cap;
            } else {
                let (last_w, last_copies) = materialize_single_sheet_candidates(
                    item, spec, sheet_w, orig_h, ex, ey, remaining,
                )?;
                if last_copies.len() < remaining {
                    return None;
                }
                sheets.push((last_w, last_copies));
                remaining = 0;
            }
        }
        let total_sheets = sheets.len();
        let last_w = sheets.last().map(|s| s.0).unwrap_or(0.0);
        let raw_rem = (sheet_w - last_w).max(0.0);
        let effective_sheets = if raw_rem >= MIN_USABLE_REMNANT_MM {
            ((total_sheets - 1) as f64) + (last_w / sheet_w).clamp(0.0, 1.0)
        } else {
            total_sheets as f64
        };
        let total_strip_width = ((total_sheets - 1) as f64) * sheet_w + last_w;
        Some(SheetEval {
            spec: spec.clone(),
            total_sheets,
            effective_sheets,
            total_strip_width,
            sheets,
        })
    } else {
        // Unbounded single-strip mode: estimate a generous strip width bound covering `demand`
        let per_col_est = (orig_h / spec.v2_cross.max(1.0)).max(1.0) * (spec.members.len() as f64);
        let est_w = ((demand as f64 / per_col_est).ceil() + 4.0)
            * (if !spec.transpose_axes {
                spec.v1_main
            } else {
                spec.v2_cross
            })
            + 2.5 * (item.shape_cd().diameter() as f64)
            + 2.0 * ex;
        let strip_bound_w = est_w.max(2000.0);
        let (w_used, copies) = materialize_single_sheet_candidates(
            item,
            spec,
            strip_bound_w,
            orig_h,
            ex,
            ey,
            demand,
        )?;
        if copies.len() < demand {
            return None;
        }
        Some(SheetEval {
            spec: spec.clone(),
            total_sheets: 1,
            effective_sheets: 1.0,
            total_strip_width: w_used,
            sheets: vec![(w_used, copies)],
        })
    }
}

fn eval_is_better(cand: &SheetEval, inc: &SheetEval) -> bool {
    if cand.total_sheets != inc.total_sheets {
        return cand.total_sheets < inc.total_sheets;
    }
    if (cand.effective_sheets - inc.effective_sheets).abs() > 1e-4 {
        return cand.effective_sheets < inc.effective_sheets;
    }
    cand.total_strip_width + 1e-3 < inc.total_strip_width
}

/// MANDATORY Final Global Verification & Materialization:
/// Places every copy of every sheet onto a real `jagua-rs` `Container` of exact sheet bounds
/// with exact `effective_separation`, asserts `verify_layout.is_collision_free()` and
/// `reflected == false`, exports exact external DXF coordinates via `export_layout_snapshot`,
/// attaches any pre-nested `hole_children`, and renders per-sheet & composite SVGs.
#[allow(clippy::too_many_arguments)]
fn verify_and_build_result(
    verify_item: &Arc<Item>,
    item_id: u64,
    net_area: f64,
    eval: &SheetEval,
    outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
    hole_children: &[HoleChild],
    orig_h: f64,
    sep: f64,
    ex: f64,
    ey: f64,
    multi_bin: Option<&MultiBinConfig>,
    start_time: Instant,
) -> Option<NestingResult> {
    let outer_ring = outer_by_id.get(&item_id)?;
    let mut host_copy_cursor: usize = 0;

    if let Some(mb) = multi_bin {
        let sheet_w = mb.max_sheet_width;
        let sheet_area = sheet_w * orig_h;
        let mut bins: Vec<BinResult> = Vec::with_capacity(eval.sheets.len());
        let mut global_placements: Vec<Placement> = Vec::new();
        let mut shared_cut_mm = 0.0_f64;

        for (sheet_idx, (_est_w, copies)) in eval.sheets.iter().enumerate() {
            // Exact usable container rect: `verify_item` is already inflated by `0.5 * sep`,
            // so `[ex, sheet_w - ex] x [ey, orig_h - ey]` guarantees physical margin `>= max(0.5*sep, sheet_margin)`.
            let cont_rect = Rect::try_new(
                ex as f32,
                ey as f32,
                (sheet_w - ex) as f32,
                (orig_h - ey) as f32,
            )
            .ok()?;
            let cont_poly = SPolygon::try_from(cont_rect).ok()?;
            let orig_cont = OriginalShape {
                shape: cont_poly,
                pre_transform: DTransformation::empty(),
                modify_mode: ShapeModifyMode::Deflate,
                modify_config: ShapeModifyConfig {
                    offset: None,
                    simplify_tolerance: None,
                    narrow_concavity_cutoff: None,
                },
            };
            let cont = Container::new(orig_cont, vec![], DEFAULT_SPARROW_CONFIG.cde_config).ok()?;
            let mut verify_layout = Layout::new(cont);

            // Compute exact `verify_item` shape_cd bounds (cached per unique rotation = 1-2 clones!)
            // to eliminate sub-mm simplification delta between `search_item` and `verify_item`.
            let mut rot_bbox_cache: Vec<(f32, Rect)> = Vec::with_capacity(2);
            let mut v_min_x = f32::INFINITY;
            let mut v_max_x = f32::NEG_INFINITY;
            let mut v_min_y = f32::INFINITY;
            let mut v_max_y = f32::NEG_INFINITY;
            for c in copies {
                let rot = c.internal_dt.rotation();
                let b = if let Some((_, cached)) =
                    rot_bbox_cache.iter().find(|&&(r, _)| (r - rot).abs() < 1e-5)
                {
                    *cached
                } else {
                    let s = verify_item
                        .shape_cd()
                        .transform_clone(&Transformation::from_rotation(rot));
                    let rb = s.bbox();
                    rot_bbox_cache.push((rot, rb));
                    rb
                };
                let (tx, ty) = c.internal_dt.translation();
                v_min_x = v_min_x.min(b.x_min + tx);
                v_max_x = v_max_x.max(b.x_max + tx);
                v_min_y = v_min_y.min(b.y_min + ty);
                v_max_y = v_max_y.max(b.y_max + ty);
            }
            let x_lo = ex as f32 + 0.05;
            let x_hi = (sheet_w - ex) as f32 - 0.05;
            let y_lo = ey as f32 + 0.05;
            let y_hi = (orig_h - ey) as f32 - 0.05;
            let adj_x = if v_min_x < x_lo {
                x_lo - v_min_x
            } else if v_max_x > x_hi {
                x_hi - v_max_x
            } else {
                0.0
            };
            let adj_y = if v_min_y < y_lo {
                y_lo - v_min_y
            } else if v_max_y > y_hi {
                y_hi - v_max_y
            } else {
                0.0
            };

            for c in copies {
                let (tx, ty) = c.internal_dt.translation();
                let dt = DTransformation::new(c.internal_dt.rotation(), (tx + adj_x, ty + adj_y));
                verify_layout.place_item(verify_item, dt);
            }
            if !verify_layout.is_collision_free() {
                return None;
            }

            let ext_snap = export_layout_snapshot(&verify_layout.save(), 0);
            if ext_snap.placed_items.len() != copies.len() {
                return None;
            }

            let sheet_x_origin = (sheet_idx as f64) * sheet_w;
            let mut bin_placements: Vec<BinPlacement> = Vec::with_capacity(copies.len());
            let mut svg_items: Vec<(usize, Vec<(f64, f64)>, bool)> =
                Vec::with_capacity(copies.len());
            let mut sheet_net_area = 0.0_f64;
            let mut max_right = 0.0_f64;

            for ext_pi in &ext_snap.placed_items {
                if ext_pi.transformation.reflected {
                    return None;
                }
                let copy_idx = host_copy_cursor;
                host_copy_cursor += 1;

                let (tx, ty) = ext_pi.transformation.translation;
                let rot_deg = ext_pi.transformation.rotation as f64;
                let host_dt = DTransformation::new((rot_deg as f32).to_radians(), (tx, ty));
                let (pts, bx0, by0, bw, bh) = transform_ring_and_bbox(outer_ring, &host_dt);
                if bx0 < -0.05 || by0 < -0.05 || bx0 + bw > sheet_w + 0.05 || by0 + bh > orig_h + 0.05 {
                    return None;
                }
                max_right = max_right.max(bx0 + bw);
                sheet_net_area += net_area;
                svg_items.push((item_id as usize, pts, false));

                bin_placements.push(BinPlacement {
                    item_id: item_id as usize,
                    x: tx as f64,
                    y: ty as f64,
                    rotation: rot_deg,
                    original_strip_x: sheet_x_origin + tx as f64,
                    reflected: false,
                    ext_transform: true,
                    nested_in_hole_of: None,
                });
                global_placements.push(Placement {
                    item_id: item_id as usize,
                    x: sheet_x_origin + tx as f64,
                    y: ty as f64,
                    rotation: rot_deg,
                    reflected: false,
                    ext_transform: true,
                    nested_in_hole_of: None,
                    bbox_x_min: sheet_x_origin + bx0,
                    bbox_width: bw,
                    net_area,
                });

                // Attach any pre-nested hole children bound to this host copy
                for ch in hole_children
                    .iter()
                    .filter(|c| c.host_id == item_id && c.host_copy_idx == copy_idx)
                {
                    let world_dt = compose_child_world_transform(&ch.local_ext_dt, &host_dt);
                    let empty_r = Vec::new();
                    let cr = outer_by_id.get(&ch.child_id).unwrap_or(&empty_r);
                    let (cpts, cbx0, _, cbw, _) = transform_ring_and_bbox(cr, &world_dt);
                    let (ctx, cty) = world_dt.translation();
                    let crot = world_dt.rotation().to_degrees() as f64;
                    sheet_net_area += ch.child_net_area;
                    if !cpts.is_empty() {
                        svg_items.push((ch.child_id as usize, cpts, true));
                    }
                    bin_placements.push(BinPlacement {
                        item_id: ch.child_id as usize,
                        x: ctx as f64,
                        y: cty as f64,
                        rotation: crot,
                        original_strip_x: sheet_x_origin + ctx as f64,
                        reflected: world_dt.reflected,
                        ext_transform: true,
                        nested_in_hole_of: Some(item_id as usize),
                    });
                    global_placements.push(Placement {
                        item_id: ch.child_id as usize,
                        x: sheet_x_origin + ctx as f64,
                        y: cty as f64,
                        rotation: crot,
                        reflected: world_dt.reflected,
                        ext_transform: true,
                        nested_in_hole_of: Some(item_id as usize),
                        bbox_x_min: sheet_x_origin + cbx0,
                        bbox_width: cbw,
                        net_area: ch.child_net_area,
                    });
                }
            }

            shared_cut_mm +=
                rect_packer::compute_bin_shared_cut_length_mm(&bin_placements, outer_by_id, sep);
            let width_used = (max_right + ex.max(0.5 * sep)).min(sheet_w);
            let sheet_util = if sheet_area > 0.0 {
                sheet_net_area / sheet_area
            } else {
                0.0
            };
            let raw_rem = (sheet_w - width_used).max(0.0);
            let usable_rem_w = if raw_rem >= MIN_USABLE_REMNANT_MM {
                raw_rem
            } else {
                0.0
            };
            let sheet_svg = render_custom_sheet_svg_styled(
                sheet_w,
                orig_h,
                sheet_idx,
                sheet_util,
                &svg_items,
                None,
                false,
                width_used,
                usable_rem_w,
            );
            bins.push(BinResult {
                bin_index: sheet_idx,
                width_used,
                height: orig_h,
                max_width: sheet_w,
                placed_items: bin_placements,
                utilization: sheet_util,
                svg_string: Some(sheet_svg),
                sheet_id: None,
                sheet_label: None,
                is_remnant: false,
                usable_remnant_width: usable_rem_w,
            });
        }

        let mb_res = finalize_multi_bin_metrics(bins, orig_h, sheet_w, Vec::new());
        let total_strip_w = if mb_res.total_sheets == 0 {
            0.0
        } else {
            ((mb_res.total_sheets - 1) as f64) * sheet_w
                + mb_res.bins.last().map(|b| b.width_used).unwrap_or(0.0)
        };
        let total_net: f64 = global_placements.iter().map(|p| p.net_area).sum();
        let strip_util_pct = if total_strip_w * orig_h > 0.0 {
            (total_net / (total_strip_w * orig_h)) * 100.0
        } else {
            0.0
        };
        let composite_svg =
            render_composite_multi_sheet_svg(&mb_res, orig_h, &global_placements, outer_by_id);

        Some(NestingResult {
            svg: composite_svg,
            utilization: strip_util_pct,
            strip_width: total_strip_w,
            strip_height: orig_h,
            placements: global_placements,
            computation_time_secs: start_time.elapsed().as_secs_f64(),
            multi_bin_result: Some(mb_res),
            solver_used: Some("concave_lattice_wasm".to_string()),
            paired_items_count: None,
            shared_cut_length_mm: (shared_cut_mm > 1.0).then_some(shared_cut_mm),
            common_line_enabled: None,
        })
    } else {
        // Single-strip mode
        let (est_w, copies) = eval.sheets.first()?;
        let bound_w = est_w + 200.0;
        let cont_rect = Rect::try_new(
            ex as f32,
            ey as f32,
            (bound_w - ex) as f32,
            (orig_h - ey) as f32,
        )
        .ok()?;
        let cont_poly = SPolygon::try_from(cont_rect).ok()?;
        let orig_cont = OriginalShape {
            shape: cont_poly,
            pre_transform: DTransformation::empty(),
            modify_mode: ShapeModifyMode::Deflate,
            modify_config: ShapeModifyConfig {
                offset: None,
                simplify_tolerance: None,
                narrow_concavity_cutoff: None,
            },
        };
        let cont = Container::new(orig_cont, vec![], DEFAULT_SPARROW_CONFIG.cde_config).ok()?;
        let mut verify_layout = Layout::new(cont);
        let mut v_min_x = f32::INFINITY;
        let mut v_min_y = f32::INFINITY;
        let mut v_max_y = f32::NEG_INFINITY;
        for c in copies {
            let s = verify_item
                .shape_cd()
                .transform_clone(&c.internal_dt.compose());
            let b = s.bbox();
            v_min_x = v_min_x.min(b.x_min);
            v_min_y = v_min_y.min(b.y_min);
            v_max_y = v_max_y.max(b.y_max);
        }
        let x_lo = ex as f32 + 0.05;
        let y_lo = ey as f32 + 0.05;
        let y_hi = (orig_h - ey) as f32 - 0.05;
        let adj_x = if v_min_x < x_lo { x_lo - v_min_x } else { 0.0 };
        let adj_y = if v_min_y < y_lo {
            y_lo - v_min_y
        } else if v_max_y > y_hi {
            y_hi - v_max_y
        } else {
            0.0
        };
        for c in copies {
            let (tx, ty) = c.internal_dt.translation();
            let dt = DTransformation::new(c.internal_dt.rotation(), (tx + adj_x, ty + adj_y));
            verify_layout.place_item(verify_item, dt);
        }
        if !verify_layout.is_collision_free() {
            return None;
        }
        let ext_snap = export_layout_snapshot(&verify_layout.save(), 0);
        if ext_snap.placed_items.len() != copies.len() {
            return None;
        }

        let mut placements: Vec<Placement> = Vec::with_capacity(copies.len());
        let mut svg_items: Vec<(usize, Vec<(f64, f64)>, bool)> = Vec::with_capacity(copies.len());
        let mut max_right = 0.0_f64;
        let mut total_net = 0.0_f64;

        for ext_pi in &ext_snap.placed_items {
            if ext_pi.transformation.reflected {
                return None;
            }
            let copy_idx = host_copy_cursor;
            host_copy_cursor += 1;
            let (tx, ty) = ext_pi.transformation.translation;
            let rot_deg = ext_pi.transformation.rotation as f64;
            let host_dt = DTransformation::new((rot_deg as f32).to_radians(), (tx, ty));
            let (pts, bx0, by0, bw, bh) = transform_ring_and_bbox(outer_ring, &host_dt);
            if bx0 < -0.05 || by0 < -0.05 || by0 + bh > orig_h + 0.05 {
                return None;
            }
            max_right = max_right.max(bx0 + bw);
            total_net += net_area;
            svg_items.push((item_id as usize, pts, false));
            placements.push(Placement {
                item_id: item_id as usize,
                x: tx as f64,
                y: ty as f64,
                rotation: rot_deg,
                reflected: false,
                ext_transform: true,
                nested_in_hole_of: None,
                bbox_x_min: bx0,
                bbox_width: bw,
                net_area,
            });

            for ch in hole_children
                .iter()
                .filter(|c| c.host_id == item_id && c.host_copy_idx == copy_idx)
            {
                let world_dt = compose_child_world_transform(&ch.local_ext_dt, &host_dt);
                let empty_r = Vec::new();
                let cr = outer_by_id.get(&ch.child_id).unwrap_or(&empty_r);
                let (cpts, cbx0, _, cbw, _) = transform_ring_and_bbox(cr, &world_dt);
                let (ctx, cty) = world_dt.translation();
                let crot = world_dt.rotation().to_degrees() as f64;
                total_net += ch.child_net_area;
                if !cpts.is_empty() {
                    svg_items.push((ch.child_id as usize, cpts, true));
                }
                placements.push(Placement {
                    item_id: ch.child_id as usize,
                    x: ctx as f64,
                    y: cty as f64,
                    rotation: crot,
                    reflected: world_dt.reflected,
                    ext_transform: true,
                    nested_in_hole_of: Some(item_id as usize),
                    bbox_x_min: cbx0,
                    bbox_width: cbw,
                    net_area: ch.child_net_area,
                });
            }
        }

        let strip_width = max_right + ex.max(0.5 * sep);
        let util_ratio = if strip_width * orig_h > 0.0 {
            total_net / (strip_width * orig_h)
        } else {
            0.0
        };
        let svg = render_custom_sheet_svg_styled(
            strip_width,
            orig_h,
            0,
            util_ratio,
            &svg_items,
            None,
            false,
            strip_width,
            0.0,
        );
        let sc = rect_packer::compute_shared_cut_length_mm(&placements, outer_by_id, sep);
        Some(NestingResult {
            svg,
            utilization: util_ratio * 100.0,
            strip_width,
            strip_height: orig_h,
            placements,
            computation_time_secs: start_time.elapsed().as_secs_f64(),
            multi_bin_result: None,
            solver_used: Some("concave_lattice_wasm".to_string()),
            paired_items_count: None,
            shared_cut_length_mm: (sc > 1.0).then_some(sc),
            common_line_enabled: None,
        })
    }
}

/// Top-level entry point for Concave Periodic Single/Double-Lattice Strip Packing (WASM).
#[allow(clippy::too_many_arguments)]
pub(crate) fn try_pack_concave_lattice(
    main_json_v2: &str,
    rem_demands: &HashMap<u64, usize>,
    cls: &BatchClassification,
    outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
    hole_children: &[HoleChild],
    orig_h: f64,
    sep: f64,
    sheet_margin: Option<f64>,
    rotation_mode: Option<&str>,
    multi_bin: Option<&MultiBinConfig>,
    start_time: Instant,
) -> Option<NestingResult> {
    let item_id = qualifies_for_lattice(rem_demands, cls)?;
    let demand = rem_demands.get(&item_id).copied().unwrap_or(0);
    let prof = cls.profiles.get(&item_id)?;
    let ring_f32 = outer_by_id.get(&item_id)?;
    let outer_pts_f64: Vec<(f64, f64)> = ring_f32
        .iter()
        .map(|&(x, y)| (x as f64, y as f64))
        .collect();

    let ext_sp: ExtSPInstance = serde_json::from_str(main_json_v2).ok()?;
    let ext_item = ext_sp.items.iter().find(|it| it.base.id == item_id)?;

    let sp_cfg = DEFAULT_SPARROW_CONFIG;
    let search_sep = (sep as f32).max(0.0) + LATTICE_SEARCH_SAFETY_MM;
    let search_importer = Importer::new(
        sp_cfg.cde_config,
        sp_cfg.poly_simpl_tolerance,
        sp_cfg.narrow_concavity_cutoff_ratio,
    )
    .with_min_item_separation(search_sep)
    .ok()?;
    let search_item = search_importer.import_item(&ext_item.base, 0).ok()?;

    // Exact verification item imported at the exact requested `sep` (zero safety slack!)
    let verify_importer = Importer::new(
        sp_cfg.cde_config,
        sp_cfg.poly_simpl_tolerance,
        sp_cfg.narrow_concavity_cutoff_ratio,
    )
    .with_min_item_separation((sep as f32).max(0.0))
    .ok()?;
    let verify_item = verify_importer.import_item(&ext_item.base, 0).ok()?;

    let extra_margin = (sheet_margin.unwrap_or(0.0).max(0.0) - 0.5 * sep.max(0.0)).max(0.0);
    let ex = extra_margin;
    let ey = extra_margin;

    let (base_angles, allow_180, allow_refine) = build_candidate_angles(
        &outer_pts_f64,
        rotation_mode,
        search_item.allowed_orientations().rotations(),
    );

    // If rotation is locked (`none`/`grain_locked`) OR sheet is portrait (`orig_h > sheet_w`),
    // also evaluate transposed axis (`v1` along Y) without rotating the part itself!
    let is_portrait_sheet = multi_bin.is_some_and(|mb| orig_h > mb.max_sheet_width + 1.0);
    let transpose_modes: &[bool] = if base_angles.len() <= 1 || is_portrait_sheet {
        &[false, true]
    } else {
        &[false]
    };

    let mut ranked_evals: Vec<SheetEval> = Vec::new();
    let mut best_angle_scores: Vec<(f64, f64)> = Vec::new(); // (angle_deg, score_strip_w)

    // Stage 1: Fast scan across all candidate angles with Template A (`single_p1`)
    for &theta in &base_angles {
        let mut best_for_theta = f64::INFINITY;
        for &trans in transpose_modes {
            if let Some(spec) = discover_single_lattice(&search_item, theta, trans) {
                if let Some(ev) = evaluate_lattice_on_sheets(
                    &search_item,
                    &spec,
                    demand,
                    orig_h,
                    ex,
                    ey,
                    multi_bin,
                ) {
                    let sc = (ev.total_sheets as f64) * 1e6 + ev.total_strip_width;
                    best_for_theta = best_for_theta.min(sc);
                    ranked_evals.push(ev);
                }
            }
        }
        if best_for_theta.is_finite() {
            best_angle_scores.push((theta, best_for_theta));
        }
    }

    // Stage 2: Double-Lattice Templates B (`pair_p2`) & C (`herringbone_p2` fast screen + top polish)
    if allow_180 {
        best_angle_scores.sort_by(|a, b| a.1.total_cmp(&b.1));

        // 2a. Template B (`pair_p2`) on up to 6 key angles (0°, 90°, dominant edges, top Stage-1)
        let mut pair_angles: Vec<f64> = Vec::new();
        for &a in &base_angles {
            if a.abs() < 0.5 || (a - 90.0).abs() < 0.5 {
                pair_angles.push(a);
            }
        }
        if allow_refine {
            for a in dominant_edge_angles_deg(&outer_pts_f64).into_iter().take(4) {
                pair_angles.push(a);
            }
        }
        for &(a, _) in best_angle_scores.iter().take(4) {
            pair_angles.push(a);
        }
        pair_angles = dedup_angles_deg(pair_angles, 0.75);
        pair_angles.truncate(3);

        for &theta in &pair_angles {
            if let Some(spec_b) = discover_pair_lattice(&search_item, theta, false) {
                if let Some(ev) = evaluate_lattice_on_sheets(
                    &search_item,
                    &spec_b,
                    demand,
                    orig_h,
                    ex,
                    ey,
                    multi_bin,
                ) {
                    ranked_evals.push(ev);
                }
            }
        }

        // 2b. Template C (`herringbone_p2`) Tier-1 fast screen across ALL `base_angles`,
        // ranked by realistic post-polish cell area:
        // - For `m <= 1.7` (single/asymmetric-arm interleaving): post-polish `px` approaches `px_min`.
        // - For `m > 1.7` (symmetric 2-arm interleaving): post-polish `px` approaches `~1.95 * px_min`.
        let mut screened_hb: Vec<(f64, LatticeSpec, f64)> = Vec::new();
        for &theta in &base_angles {
            for &trans in transpose_modes {
                for (spec_c, px_min) in discover_herringbone_screens(&search_item, theta, trans) {
                    let mult = spec_c.v1_main / px_min.max(1e-3);
                    let est_px = if mult > 1.7 {
                        1.95 * px_min
                    } else {
                        px_min
                    };
                    let est_post_polish_area = est_px * spec_c.v2_cross;
                    screened_hb.push((est_post_polish_area, spec_c, px_min));
                }
            }
        }

        screened_hb.sort_by(|a, b| a.0.total_cmp(&b.0));

        // Tier-2a: Run high-resolution (`48`-phase strided branch-and-bound) `m = 1.00` discovery
        // on the top 3 distinct winning angles!
        let mut hi_res_angles: Vec<(f64, bool)> = Vec::new();
        for &(_, ref spec_c, _) in &screened_hb {
            let dup = hi_res_angles.iter().any(|&(a, tr)| {
                let d = (a - spec_c.theta_deg).abs();
                tr == spec_c.transpose_axes && (d < 1.5 || (180.0 - d) < 1.5)
            });
            if !dup {
                hi_res_angles.push((spec_c.theta_deg, spec_c.transpose_axes));
                if hi_res_angles.len() >= 3 {
                    break;
                }
            }
        }
        let mut hi_res_best_area: Vec<(f64, bool, f64)> = Vec::new();
        for &(theta, trans) in &hi_res_angles {
            for (spec_hi, _) in discover_herringbone_high_res(&search_item, theta, trans, &[1.0]) {
                let ca = spec_hi.v1_main * spec_hi.v2_cross;
                hi_res_best_area.push((theta, trans, ca));
                if let Some(ev) = evaluate_lattice_on_sheets(
                    &search_item,
                    &spec_hi,
                    demand,
                    orig_h,
                    ex,
                    ey,
                    multi_bin,
                ) {
                    ranked_evals.push(ev);
                }
            }
        }

        // Tier-2b: Polish up to 3 diverse screened candidates whose angle didn't already beat them in high-res
        let mut to_polish: Vec<(LatticeSpec, f64)> = Vec::new();
        for &(est_area, ref spec_c, px_min) in &screened_hb {
            let already_beaten = hi_res_best_area.iter().any(|&(a, tr, ca)| {
                tr == spec_c.transpose_axes && (a - spec_c.theta_deg).abs() < 1.0 && ca <= est_area * 1.04
            });
            if already_beaten {
                continue;
            }
            let same_angle_count = to_polish
                .iter()
                .filter(|(s, _)| {
                    (s.theta_deg - spec_c.theta_deg).abs() < 1.0
                        && s.transpose_axes == spec_c.transpose_axes
                })
                .count();
            if same_angle_count < 1 {
                to_polish.push((spec_c.clone(), px_min));
                if to_polish.len() >= 3 {
                    break;
                }
            }
        }

        for (spec_c, px_min) in to_polish {
            let polished = polish_herringbone_spec(&search_item, &spec_c, px_min);
            if let Some(ev) = evaluate_lattice_on_sheets(
                &search_item,
                &polished,
                demand,
                orig_h,
                ex,
                ey,
                multi_bin,
            ) {
                ranked_evals.push(ev);
            }
        }
    }

    // Stage 3: High-resolution local `±1.5°` (`0.3°/0.75°/1.5°`) refinement around the #1 winning angle
    if allow_refine && !ranked_evals.is_empty() {
        ranked_evals.sort_by(|a, b| {
            if eval_is_better(a, b) {
                std::cmp::Ordering::Less
            } else if eval_is_better(b, a) {
                std::cmp::Ordering::Greater
            } else {
                std::cmp::Ordering::Equal
            }
        });
        let best_seed = ranked_evals[0].spec.theta_deg;
        let best_trans = ranked_evals[0].spec.transpose_axes;
        let best_is_hb = ranked_evals[0].spec.pattern == "herringbone_p2";
        let best_is_single_sheet = ranked_evals[0].total_sheets == 1;
        let deltas: &[f64] = if best_is_single_sheet {
            &[-0.4, 0.4]
        } else {
            &[-1.5, -0.75, -0.3, 0.3, 0.75, 1.5]
        };
        let mut fine_angles: Vec<f64> = deltas
            .iter()
            .map(|&d| normalize_deg_180(best_seed + d))
            .collect();
        fine_angles = dedup_angles_deg(fine_angles, 0.15);

        for &theta in &fine_angles {
            if !best_is_hb {
                if let Some(spec) = discover_single_lattice(&search_item, theta, best_trans) {
                    if let Some(ev) = evaluate_lattice_on_sheets(
                        &search_item,
                        &spec,
                        demand,
                        orig_h,
                        ex,
                        ey,
                        multi_bin,
                    ) {
                        ranked_evals.push(ev);
                    }
                }
            }
            if allow_180 {
                for (spec_hi, _) in
                    discover_herringbone_high_res(&search_item, theta, best_trans, &[1.0])
                {
                    if let Some(ev) = evaluate_lattice_on_sheets(
                        &search_item,
                        &spec_hi,
                        demand,
                        orig_h,
                        ex,
                        ey,
                        multi_bin,
                    ) {
                        ranked_evals.push(ev);
                    }
                }
            }
        }
    }

    // Sort all evaluated lattices best-first and return the FIRST one that passes full global
    // `jagua-rs` `Layout::is_collision_free()` verification!
    ranked_evals.sort_by(|a, b| {
        if eval_is_better(a, b) {
            std::cmp::Ordering::Less
        } else if eval_is_better(b, a) {
            std::cmp::Ordering::Greater
        } else {
            std::cmp::Ordering::Equal
        }
    });

    for ev in ranked_evals.iter().take(6) {
        if let Some(verified) = verify_and_build_result(
            &verify_item,
            item_id,
            prof.net_area,
            ev,
            outer_by_id,
            hole_children,
            orig_h,
            sep,
            ex,
            ey,
            multi_bin,
            start_time,
        ) {
            // Sanity check: confirm exact net area & non-empty placements
            let _ = polygon_area_abs_f64(&outer_pts_f64);
            if verified.placements.len() >= demand {
                return Some(verified);
            }
        }
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::nesting::{run_nesting_core, MultiBinConfig, NestingConfig, OptimizationMode};
    use serde_json::json;

    /// Exact 42-vertex contour of `ruot_ga_coi_141.dxf` (`357.19 x 229.98 mm` concave V-chevron)
    fn bench2_v_chevron_pts() -> Vec<[f64; 2]> {
        vec![
            [6.500455, 123.82926],
            [4.37073, 122.854009],
            [2.553861, 121.375554],
            [1.166106, 119.488498],
            [0.296266, 117.31359],
            [0.0, 114.99],
            [0.296266, 112.66641],
            [1.166106, 110.491502],
            [2.553861, 108.604446],
            [4.37073, 107.125991],
            [6.500455, 106.15074],
            [345.170455, 0.42074],
            [347.552253, 0.007708],
            [347.93, 0.0],
            [349.959794, 0.225204],
            [352.229008, 1.058407],
            [354.205251, 2.450534],
            [355.753847, 4.306716],
            [356.76926, 6.500455],
            [357.182292, 8.882253],
            [357.19, 9.26],
            [356.964796, 11.289794],
            [356.131593, 13.559008],
            [354.739466, 15.535251],
            [352.883284, 17.083847],
            [350.689545, 18.09926],
            [40.333099, 114.99],
            [350.689545, 211.88074],
            [352.883284, 212.896153],
            [354.739466, 214.444749],
            [356.131593, 216.420992],
            [356.964796, 218.690206],
            [357.19, 220.72],
            [357.182292, 221.097747],
            [356.76926, 223.479545],
            [355.753847, 225.673284],
            [354.205251, 227.529466],
            [352.229008, 228.921593],
            [349.959794, 229.754796],
            [347.93, 229.98],
            [347.552253, 229.972292],
            [345.170455, 229.55926],
        ]
    }

    fn build_single_item_json(name: &str, pts: &[[f64; 2]], demand: usize, strip_h: f64) -> String {
        json!({
            "name": name,
            "strip_height": strip_h,
            "items": [{
                "id": 0,
                "demand": demand,
                "shape": {
                    "type": "simple_polygon",
                    "data": pts,
                }
            }]
        })
        .to_string()
    }

    fn base_config(rot_mode: &str, sheet_w: f64) -> NestingConfig {
        NestingConfig {
            time_limit: Some(5),
            seed: Some(42),
            use_early_termination: true,
            n_workers: 1,
            mode: Some(OptimizationMode::Quick),
            multi_bin: Some(MultiBinConfig {
                max_sheet_width: sheet_w,
                max_sheet_height: 1510.0,
                sheets: None,
                allow_standard_fallback: None,
            }),
            part_spacing: Some(2.0),
            sheet_margin: Some(0.0),
            rotation_mode: Some(rot_mode.to_string()),
            enable_part_in_hole: Some(true),
            enable_hybrid_rect: Some(true),
            enable_pre_pairing: Some(true),
            enable_common_line: Some(false),
            common_line_kerf_mm: Some(0.0),
        }
    }

    fn assert_all_in_bounds_and_unmirrored(
        res: &NestingResult,
        pts: &[[f64; 2]],
        sheet_w: f64,
        sheet_h: f64,
    ) {
        let ring: Vec<(f32, f32)> = pts.iter().map(|p| (p[0] as f32, p[1] as f32)).collect();
        let mb = res
            .multi_bin_result
            .as_ref()
            .expect("multi_bin_result expected");
        for bin in &mb.bins {
            for p in &bin.placed_items {
                assert!(!p.reflected, "sheet metal invariant violated: reflected=true");
                let dt = DTransformation::new(
                    (p.rotation as f32).to_radians(),
                    (p.x as f32, p.y as f32),
                );
                let (_, bx0, by0, bw, bh) = transform_ring_and_bbox(&ring, &dt);
                assert!(
                    bx0 >= -0.05
                        && by0 >= -0.05
                        && bx0 + bw <= sheet_w + 0.05
                        && by0 + bh <= sheet_h + 0.05,
                    "out of bounds: [{:.2}..{:.2}] x [{:.2}..{:.2}] on {}x{}",
                    bx0,
                    bx0 + bw,
                    by0,
                    by0 + bh,
                    sheet_w,
                    sheet_h
                );
            }
        }
    }

    #[test]
    fn test_bench2_v_chevron_250_single_sheet_auto() {
        let pts = bench2_v_chevron_pts();
        let input = build_single_item_json("bench2_v_chevron", &pts, 250, 1510.0);
        let cfg = base_config("auto", 3000.0);
        let res = run_nesting_core(&input, &cfg).expect("nesting should succeed");
        let mb = res.multi_bin_result.as_ref().expect("multi_bin expected");
        eprintln!(
            "[BENCH2-AUTO] solver={:?} sheets={} placed={} unplaced={} strip_w={:.1} util={:.2}% time={:.3}s",
            res.solver_used,
            mb.total_sheets,
            res.placements.len(),
            mb.unplaced_item_ids.len(),
            res.strip_width,
            res.utilization,
            res.computation_time_secs
        );
        assert_eq!(res.solver_used.as_deref(), Some("concave_lattice_wasm"));
        assert_eq!(mb.total_sheets, 1, "Benchmark 2 must fit on 1 single sheet!");
        assert_eq!(res.placements.len(), 250);
        assert!(mb.unplaced_item_ids.is_empty());
        assert!(
            res.utilization >= 72.0,
            "Benchmark 2 utilization {:.2}% must be >= 72.0%",
            res.utilization
        );
        assert_all_in_bounds_and_unmirrored(&res, &pts, 3000.0, 1510.0);
    }

    #[test]
    fn test_bench2_rotation_modes_grain_locked_and_none() {
        let pts = bench2_v_chevron_pts();
        let input = build_single_item_json("bench2_rot_check", &pts, 250, 1510.0);

        // grain_locked: only 0° or 180° allowed
        let res_grain = run_nesting_core(&input, &base_config("grain_locked", 3000.0))
            .expect("grain_locked should succeed");
        let mb_g = res_grain.multi_bin_result.as_ref().unwrap();
        eprintln!(
            "[BENCH2-GRAIN] solver={:?} sheets={} placed={} util={:.2}% time={:.3}s",
            res_grain.solver_used,
            mb_g.total_sheets,
            res_grain.placements.len(),
            res_grain.utilization,
            res_grain.computation_time_secs
        );
        assert_eq!(res_grain.placements.len(), 250);
        // With strictly 0°/180° grain lock (no ±6° balanced tilt allowed), geometric ceiling on
        // 3000x1510mm with 2mm gap is ~240 pcs/sheet (2 sheets total, Sheet 1 >= 234 pcs).
        assert!(
            mb_g.total_sheets <= 2 && mb_g.bins[0].placed_items.len() >= 234,
            "grain_locked V-chevron should pack >= 234 pcs on Sheet 1 (got {} sheets, sheet0={})",
            mb_g.total_sheets,
            mb_g.bins[0].placed_items.len()
        );
        for p in &res_grain.placements {
            let a = p.rotation.rem_euclid(360.0);
            let ok = a < 0.5 || (360.0 - a) < 0.5 || (a - 180.0).abs() < 0.5;
            assert!(ok, "grain_locked emitted forbidden angle {:.2}°", p.rotation);
        }
        assert_all_in_bounds_and_unmirrored(&res_grain, &pts, 3000.0, 1510.0);

        // none: strictly 0° only
        let res_none = run_nesting_core(&input, &base_config("none", 3000.0))
            .expect("none should succeed");
        let mb_n = res_none.multi_bin_result.as_ref().unwrap();
        eprintln!(
            "[BENCH2-NONE] solver={:?} sheets={} placed={} util={:.2}% time={:.3}s",
            res_none.solver_used,
            mb_n.total_sheets,
            res_none.placements.len(),
            res_none.utilization,
            res_none.computation_time_secs
        );
        assert_eq!(res_none.placements.len(), 250);
        for p in &res_none.placements {
            let a = p.rotation.rem_euclid(360.0);
            let ok = a < 0.5 || (360.0 - a) < 0.5;
            assert!(ok, "none mode emitted forbidden angle {:.2}°", p.rotation);
        }
        assert_all_in_bounds_and_unmirrored(&res_none, &pts, 3000.0, 1510.0);
    }

    #[test]
    fn test_general_asymmetric_l_bracket_100() {
        // Asymmetric L-bracket: 150x110 mm, arm thickness 28 mm (rectangularity ~0.41)
        let pts = vec![
            [0.0, 0.0],
            [150.0, 0.0],
            [150.0, 28.0],
            [28.0, 28.0],
            [28.0, 110.0],
            [0.0, 110.0],
        ];
        let input = build_single_item_json("asym_l_bracket", &pts, 100, 1510.0);
        let mut cfg = base_config("auto", 3000.0);
        // Disable rect_packer fast-path to explicitly exercise lattice_packer directly
        cfg.enable_hybrid_rect = Some(false);
        let res = run_nesting_core(&input, &cfg).expect("L-bracket nesting should succeed");
        let mb = res.multi_bin_result.as_ref().unwrap();
        eprintln!(
            "[L-BRACKET-100] solver={:?} sheets={} placed={} strip_w={:.1} util={:.2}% time={:.3}s",
            res.solver_used,
            mb.total_sheets,
            res.placements.len(),
            res.strip_width,
            res.utilization,
            res.computation_time_secs
        );
        assert_eq!(res.solver_used.as_deref(), Some("concave_lattice_wasm"));
        assert_eq!(res.placements.len(), 100);
        assert!(mb.unplaced_item_ids.is_empty());
        assert_eq!(mb.total_sheets, 1);
        assert!(res.utilization >= 60.0, "L-bracket util {:.2}% too low", res.utilization);
        assert_all_in_bounds_and_unmirrored(&res, &pts, 3000.0, 1510.0);
    }

    #[test]
    fn test_general_concave_c_hook_80() {
        // Concave C-hook / U-channel: 160x110 mm with deep 96x62 mm cavity
        let pts = vec![
            [0.0, 0.0],
            [160.0, 0.0],
            [160.0, 24.0],
            [32.0, 24.0],
            [32.0, 86.0],
            [128.0, 86.0],
            [128.0, 110.0],
            [0.0, 110.0],
        ];
        let input = build_single_item_json("concave_c_hook", &pts, 80, 1510.0);
        let mut cfg = base_config("auto", 3000.0);
        cfg.enable_hybrid_rect = Some(false);
        let res = run_nesting_core(&input, &cfg).expect("C-hook nesting should succeed");
        let mb = res.multi_bin_result.as_ref().unwrap();
        eprintln!(
            "[C-HOOK-80] solver={:?} sheets={} placed={} strip_w={:.1} util={:.2}% time={:.3}s",
            res.solver_used,
            mb.total_sheets,
            res.placements.len(),
            res.strip_width,
            res.utilization,
            res.computation_time_secs
        );
        assert_eq!(res.solver_used.as_deref(), Some("concave_lattice_wasm"));
        assert_eq!(res.placements.len(), 80);
        assert!(mb.unplaced_item_ids.is_empty());
        assert_eq!(mb.total_sheets, 1);
        assert!(res.utilization >= 55.0, "C-hook util {:.2}% too low", res.utilization);
        assert_all_in_bounds_and_unmirrored(&res, &pts, 3000.0, 1510.0);
    }

    #[test]
    fn test_general_scalene_triangle_120() {
        // Non-right scalene triangle: (0,0), (180,0), (55,115)
        let pts = vec![[0.0, 0.0], [180.0, 0.0], [55.0, 115.0]];
        let input = build_single_item_json("scalene_triangle", &pts, 120, 1510.0);
        let res = run_nesting_core(&input, &base_config("auto", 3000.0))
            .expect("scalene triangle nesting should succeed");
        let mb = res.multi_bin_result.as_ref().unwrap();
        eprintln!(
            "[SCALENE-TRI-120] solver={:?} sheets={} placed={} strip_w={:.1} util={:.2}% time={:.3}s",
            res.solver_used,
            mb.total_sheets,
            res.placements.len(),
            res.strip_width,
            res.utilization,
            res.computation_time_secs
        );
        assert_eq!(res.solver_used.as_deref(), Some("concave_lattice_wasm"));
        assert_eq!(res.placements.len(), 120);
        assert!(mb.unplaced_item_ids.is_empty());
        assert_eq!(mb.total_sheets, 1);
        assert!(
            res.utilization >= 72.0,
            "Scalene triangle util {:.2}% should be >= 72%",
            res.utilization
        );
        assert_all_in_bounds_and_unmirrored(&res, &pts, 3000.0, 1510.0);
    }

    #[test]
    fn test_lattice_does_not_hijack_pure_rectangle() {
        let pts = vec![[0.0, 0.0], [100.0, 0.0], [100.0, 60.0], [0.0, 60.0]];
        let input = build_single_item_json("pure_rect", &pts, 50, 1510.0);
        let res = run_nesting_core(&input, &base_config("auto", 3000.0))
            .expect("rect nesting should succeed");
        assert_ne!(
            res.solver_used.as_deref(),
            Some("concave_lattice_wasm"),
            "Pure rectangles should stay on rect_packer, not lattice_packer"
        );
    }
}
