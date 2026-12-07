//! Phase 4A: Geometry Classifier & Collision-Free Pairwise Polygon Clustering
//!
//! Analyzes outer contours to compute rectangularity, orthogonal edge share,
//! convex-hull solidity, and rotation permissions, and discovers exact
//! collision-free 2-item interlocking pairs (`0°+180°` centrosymmetric or
//! `0°+0°` concave pocket nesting) via `jagua-rs` `CDEngine`.
//!
//! Safety invariants:
//! - Never uses mirror reflection (`reflected == false` strictly) to preserve
//!   sheet-metal bend direction, countersinks, and brushed top grain.
//! - Every interlocked pair is verified collision-free in `jagua-rs` with full
//!   `effective_separation` clearance.

use super::hole_nester::{compose_child_world_transform, transform_ring_and_bbox};
use super::json_compat::{is_orthogonal_rectilinear, is_quasi_orthogonal};
use anyhow::Result;
use jagua_rs::collision_detection::hazards::filter::NoFilter;
use jagua_rs::entities::{Container, Item, Layout};
use jagua_rs::geometry::geo_enums::RotationRange;
use jagua_rs::geometry::geo_traits::Transformable;
use jagua_rs::geometry::primitives::{Point, Rect, SPolygon};
use jagua_rs::geometry::shape_modification::{ShapeModifyConfig, ShapeModifyMode};
use jagua_rs::geometry::{DTransformation, OriginalShape, Transformation};
use jagua_rs::io::export::export_layout_snapshot;
use jagua_rs::io::ext_repr::ExtRotation;
use jagua_rs::io::import::Importer;
use jagua_rs::probs::spp::io::ext_repr::ExtSPInstance;
use log::info;
use serde_json::{json, Value};
use sparrow::config::DEFAULT_SPARROW_CONFIG;
use std::collections::HashMap;
use std::sync::Arc;

/// Synthetic ID offset used when encoding 2-part Convex-Hull Super-Items for `sparrow`
pub const SUPER_ITEM_ID_BASE: u64 = 1_000_000;

#[derive(Debug, Clone)]
pub struct ItemShapeProfile {
    pub item_id: u64,
    pub outer_area: f64,
    pub net_area: f64,
    pub bbox_x_min: f64,
    pub bbox_y_min: f64,
    pub bbox_width: f64,
    pub bbox_height: f64,
    /// `outer_area / (bbox_width * bbox_height)` in `(0, 1]`
    pub rectangularity: f64,
    pub hull_area: f64,
    /// `outer_area / hull_area` in `(0, 1]`
    pub hull_fill: f64,
    pub vertex_count: usize,
    pub is_orthogonal: bool,
    pub is_quasi_orthogonal: bool,
    pub allow_rot_90: bool,
    pub allow_rot_180: bool,
}

#[derive(Debug, Clone)]
pub struct PairClusterSpec {
    pub item_id: u64,
    /// External transform placing Member A inside the normalized `[0, bbox_width] x [0, bbox_height]` cluster frame
    pub member_a_local_dt: DTransformation,
    /// External transform placing Member B inside the normalized `[0, bbox_width] x [0, bbox_height]` cluster frame
    pub member_b_local_dt: DTransformation,
    pub bbox_width: f64,
    pub bbox_height: f64,
    /// `(2 * outer_area) / (bbox_width * bbox_height)`
    pub pair_bbox_fill: f64,
    /// Strictly CCW 2D convex hull of the combined pair in the normalized cluster frame
    pub convex_hull_ccw: Vec<(f32, f32)>,
    /// `(2 * outer_area) / hull_area(pair)`
    pub pair_hull_fill: f64,
    pub allow_rot_90: bool,
}

#[derive(Debug, Clone)]
pub struct BatchClassification {
    pub profiles: HashMap<u64, ItemShapeProfile>,
    pub pairs: HashMap<u64, PairClusterSpec>,
    /// Fraction of total remaining outer area belonging to orthogonal-perimeter items (`>= 0.96`)
    pub ortho_area_ratio: f64,
    /// Fraction of total remaining outer area belonging to orthogonal or quasi-orthogonal items
    pub quasi_ortho_area_ratio: f64,
    /// Fraction of total remaining outer area belonging to pure rectangles (`rectangularity >= 0.98`)
    pub pure_rect_area_ratio: f64,
    /// Total remaining outer area divided by total bounding-box area AFTER applying beneficial `PairClusterSpec`s
    pub effective_bbox_fill: f64,
}

/// Compute 2D Monotone-Chain Convex Hull (strictly CCW, without duplicate closing point).
pub fn convex_hull_ccw_f64(points: &[(f64, f64)]) -> Vec<(f64, f64)> {
    if points.len() < 3 {
        return points.to_vec();
    }
    let mut pts = points.to_vec();
    pts.sort_by(|a, b| {
        a.0.total_cmp(&b.0).then_with(|| a.1.total_cmp(&b.1))
    });
    pts.dedup_by(|a, b| (a.0 - b.0).abs() < 1e-4 && (a.1 - b.1).abs() < 1e-4);
    if pts.len() < 3 {
        return pts;
    }

    fn cross(o: (f64, f64), a: (f64, f64), b: (f64, f64)) -> f64 {
        (a.0 - o.0) * (b.1 - o.1) - (a.1 - o.1) * (b.0 - o.0)
    }

    let mut lower: Vec<(f64, f64)> = Vec::with_capacity(pts.len());
    for &p in &pts {
        while lower.len() >= 2 && cross(lower[lower.len() - 2], lower[lower.len() - 1], p) <= 1e-6 {
            lower.pop();
        }
        lower.push(p);
    }

    let mut upper: Vec<(f64, f64)> = Vec::with_capacity(pts.len());
    for &p in pts.iter().rev() {
        while upper.len() >= 2 && cross(upper[upper.len() - 2], upper[upper.len() - 1], p) <= 1e-6 {
            upper.pop();
        }
        upper.push(p);
    }

    lower.pop();
    upper.pop();
    lower.extend(upper);
    lower
}

pub fn polygon_area_abs_f64(pts: &[(f64, f64)]) -> f64 {
    if pts.len() < 3 {
        return 0.0;
    }
    let mut s = 0.0_f64;
    for i in 0..pts.len() {
        let (x1, y1) = pts[i];
        let (x2, y2) = pts[(i + 1) % pts.len()];
        s += x1 * y2 - x2 * y1;
    }
    0.5 * s.abs()
}

fn check_angle_allowed(rot_range: &RotationRange, target_rad: f32) -> bool {
    match rot_range {
        RotationRange::Continuous => true,
        RotationRange::None => target_rad.abs() < 1e-3,
        RotationRange::Discrete(angles) => angles.iter().any(|&a| {
            let diff = (a - target_rad).rem_euclid(std::f32::consts::TAU);
            diff < 1e-2 || (std::f32::consts::TAU - diff) < 1e-2
        }),
    }
}

fn ext_rot_allows_deg(rot: &ExtRotation, target_deg: f32) -> bool {
    let t = target_deg.rem_euclid(360.0);
    match rot {
        ExtRotation::Continuous {} => true,
        ExtRotation::Stepped { step } => {
            if *step <= 0.0 || !step.is_finite() {
                return false;
            }
            let k = (t / step).round();
            let d = (k * step - t).abs();
            d < 0.25 || (360.0 - d).abs() < 0.25
        }
        ExtRotation::Discrete { angles } => angles.iter().any(|&a| {
            let d = (a.rem_euclid(360.0) - t).abs();
            d < 0.25 || (360.0 - d) < 0.25
        }),
    }
}

/// Analyze all active items in `main_json_v2` and synthesize collision-free `PairClusterSpec`s
/// for non-rectangular items with `demand >= 2`.
pub fn analyze_and_pair_items(
    main_json_v2: &str,
    outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
    hole_areas_by_id: &HashMap<u64, f64>,
    demands_by_id: &HashMap<u64, usize>,
    effective_separation: f32,
    enable_pre_pairing: bool,
) -> Result<BatchClassification> {
    let ext_sp: ExtSPInstance = serde_json::from_str(main_json_v2)?;
    let sparrow_cfg = DEFAULT_SPARROW_CONFIG;
    // Add a 0.05mm numerical safety margin during pair discovery so downstream f32
    // export/shift/cluster-rotation round-trips never nudge an exact-contact pair
    // across the `effective_separation` boundary.
    let pair_search_sep = effective_separation.max(0.0) + 0.05;
    let importer = Importer::new(
        sparrow_cfg.cde_config,
        sparrow_cfg.poly_simpl_tolerance,
        sparrow_cfg.narrow_concavity_cutoff_ratio,
    )
    .with_min_item_separation(pair_search_sep)?;

    let mut profiles: HashMap<u64, ItemShapeProfile> = HashMap::new();
    let mut pairs: HashMap<u64, PairClusterSpec> = HashMap::new();

    let mut total_outer_area = 0.0_f64;
    let mut ortho_outer_area = 0.0_f64;
    let mut quasi_ortho_outer_area = 0.0_f64;
    let mut pure_rect_outer_area = 0.0_f64;
    let mut total_effective_bbox_area = 0.0_f64;

    for (idx, ext_item) in ext_sp.items.iter().enumerate() {
        let id = ext_item.base.id;
        let qty = demands_by_id.get(&id).copied().unwrap_or(ext_item.demand as usize);
        if qty == 0 {
            continue;
        }

        let Some(ring_f32) = outer_by_id.get(&id) else {
            continue;
        };
        if ring_f32.len() < 3 {
            continue;
        }

        let ext_rot = &ext_item.base.orientation.rotation;
        let allow_rot_90 = ext_rot_allows_deg(ext_rot, 90.0) && ext_rot_allows_deg(ext_rot, 270.0);
        let allow_rot_180 = ext_rot_allows_deg(ext_rot, 180.0);

        let pts_f64: Vec<(f64, f64)> = ring_f32.iter().map(|&(x, y)| (x as f64, y as f64)).collect();
        let outer_area = polygon_area_abs_f64(&pts_f64).max(1e-6);
        let hole_area = hole_areas_by_id.get(&id).copied().unwrap_or(0.0);
        let net_area = (outer_area - hole_area).max(0.0);

        let mut x_min = f64::INFINITY;
        let mut y_min = f64::INFINITY;
        let mut x_max = f64::NEG_INFINITY;
        let mut y_max = f64::NEG_INFINITY;
        for &(x, y) in &pts_f64 {
            x_min = x_min.min(x);
            y_min = y_min.min(y);
            x_max = x_max.max(x);
            y_max = y_max.max(y);
        }
        let bw = (x_max - x_min).max(1e-3);
        let bh = (y_max - y_min).max(1e-3);
        let bbox_area = bw * bh;
        let rectangularity = (outer_area / bbox_area).clamp(0.0, 1.0);

        let hull_pts = convex_hull_ccw_f64(&pts_f64);
        let hull_area = polygon_area_abs_f64(&hull_pts).max(outer_area);
        let hull_fill = (outer_area / hull_area).clamp(0.0, 1.0);
        let is_ortho = is_orthogonal_rectilinear(&pts_f64);
        let is_quasi_ortho = is_quasi_orthogonal(&pts_f64);

        let profile = ItemShapeProfile {
            item_id: id,
            outer_area,
            net_area,
            bbox_x_min: x_min,
            bbox_y_min: y_min,
            bbox_width: bw,
            bbox_height: bh,
            rectangularity,
            hull_area,
            hull_fill,
            vertex_count: pts_f64.len(),
            is_orthogonal: is_ortho,
            is_quasi_orthogonal: is_quasi_ortho,
            allow_rot_90,
            allow_rot_180,
        };

        let item_total_outer = outer_area * (qty as f64);
        total_outer_area += item_total_outer;
        if is_ortho {
            ortho_outer_area += item_total_outer;
        }
        if is_ortho || is_quasi_ortho {
            quasi_ortho_outer_area += item_total_outer;
        }
        if is_ortho && rectangularity >= 0.98 {
            pure_rect_outer_area += item_total_outer;
        }

        let mut paired_bbox_used = false;
        if enable_pre_pairing && qty >= 2 && rectangularity < 0.96 {
            let item_arc = importer.import_item(&ext_item.base, idx)?;
            if let Some(pair_spec) = find_best_interlocked_pair(
                &item_arc,
                ring_f32,
                &profile,
                sparrow_cfg.cde_config,
            ) {
                let improves_bbox = pair_spec.pair_bbox_fill >= rectangularity * 1.12;
                let forms_solid_hull = pair_spec.pair_hull_fill >= 0.95 && profile.vertex_count <= 5;
                let interlocks_concave_pocket =
                    profile.hull_fill < 0.95 && pair_spec.pair_hull_fill > profile.hull_fill + 0.005;
                if improves_bbox || forms_solid_hull || interlocks_concave_pocket {
                    if pair_spec.pair_bbox_fill >= rectangularity * 1.10 {
                        let n_pairs = qty / 2;
                        let rem_single = qty % 2;
                        total_effective_bbox_area += (n_pairs as f64)
                            * (pair_spec.bbox_width * pair_spec.bbox_height)
                            + (rem_single as f64) * bbox_area;
                        paired_bbox_used = true;
                    }
                    info!(
                        "[PRE-PAIRING] Item {} paired: bbox {:.1}x{:.1}mm (bbox_fill {:.1}% -> {:.1}%, hull_fill {:.1}% -> {:.1}%)",
                        id,
                        pair_spec.bbox_width,
                        pair_spec.bbox_height,
                        rectangularity * 100.0,
                        pair_spec.pair_bbox_fill * 100.0,
                        profile.hull_fill * 100.0,
                        pair_spec.pair_hull_fill * 100.0
                    );
                    pairs.insert(id, pair_spec);
                }
            }
        }

        if !paired_bbox_used {
            total_effective_bbox_area += (qty as f64) * bbox_area;
        }

        profiles.insert(id, profile);
    }

    let ortho_area_ratio = if total_outer_area > 0.0 {
        ortho_outer_area / total_outer_area
    } else {
        0.0
    };
    let quasi_ortho_area_ratio = if total_outer_area > 0.0 {
        quasi_ortho_outer_area / total_outer_area
    } else {
        0.0
    };
    let pure_rect_area_ratio = if total_outer_area > 0.0 {
        pure_rect_outer_area / total_outer_area
    } else {
        0.0
    };
    let effective_bbox_fill = if total_effective_bbox_area > 0.0 {
        (total_outer_area / total_effective_bbox_area).clamp(0.0, 1.0)
    } else {
        0.0
    };

    Ok(BatchClassification {
        profiles,
        pairs,
        ortho_area_ratio,
        quasi_ortho_area_ratio,
        pure_rect_area_ratio,
        effective_bbox_fill,
    })
}

/// Discover the tightest collision-free 2-copy interlocking pose of `item` using `jagua-rs` `CDEngine`.
fn find_best_interlocked_pair(
    item: &Arc<Item>,
    outer_ring: &[(f32, f32)],
    profile: &ItemShapeProfile,
    cde_config: jagua_rs::collision_detection::CDEConfig,
) -> Option<PairClusterSpec> {
    let diam = item.shape_cd().diameter().max(50.0);
    let bound = 4.5 * diam;
    let sandbox_rect = Rect::try_new(-bound, -bound, bound, bound).ok()?;
    let sandbox_poly = SPolygon::try_from(sandbox_rect).ok()?;
    let orig_cont = OriginalShape {
        shape: sandbox_poly,
        pre_transform: DTransformation::empty(),
        modify_mode: ShapeModifyMode::Deflate,
        modify_config: ShapeModifyConfig {
            offset: None,
            simplify_tolerance: None,
            narrow_concavity_cutoff: None,
        },
    };
    let cont = Container::new(orig_cont, vec![], cde_config).ok()?;
    let mut base_layout = Layout::new(cont);
    base_layout.place_item(item, DTransformation::new(0.0, (0.0, 0.0)));

    let shape_a = item.shape_cd();
    let ab = shape_a.bbox();
    let verts_a: Vec<(f64, f64)> = shape_a
        .vertices()
        .iter()
        .map(|p| (p.0 as f64, p.1 as f64))
        .collect();
    let use_hull_obj = !profile.is_orthogonal;

    let mut candidate_rots: Vec<f32> = vec![0.0];
    if profile.allow_rot_180 {
        candidate_rots.push(std::f32::consts::PI);
    }
    if profile.allow_rot_90 {
        candidate_rots.push(std::f32::consts::FRAC_PI_2);
        candidate_rots.push(3.0 * std::f32::consts::FRAC_PI_2);
    }

    let mut best_objective = f32::INFINITY;
    let mut best_internal_b: Option<DTransformation> = None;

    const N_RAYS: usize = 36;
    for &rot_b in &candidate_rots {
        let rot_shape_b = item
            .shape_cd()
            .transform_clone(&Transformation::from_rotation(rot_b));
        let verts_b_rot: Vec<(f64, f64)> = rot_shape_b
            .vertices()
            .iter()
            .map(|p| (p.0 as f64, p.1 as f64))
            .collect();

        for ray_idx in 0..N_RAYS {
            let angle = (ray_idx as f32) * std::f32::consts::TAU / (N_RAYS as f32);
            let (ux, uy) = (angle.cos(), angle.sin());

            let mut lo = 0.0_f32;
            let mut hi = 2.1 * diam;

            let far_poly = rot_shape_b
                .transform_clone(&Transformation::from_translation((hi * ux, hi * uy)));
            if base_layout.cde().detect_poly_collision(&far_poly, &NoFilter) {
                continue;
            }

            // Binary search exact contact distance along ray
            for _ in 0..12 {
                let mid = 0.5 * (lo + hi);
                let cand = rot_shape_b
                    .transform_clone(&Transformation::from_translation((mid * ux, mid * uy)));
                if base_layout.cde().detect_poly_collision(&cand, &NoFilter) {
                    lo = mid;
                } else {
                    hi = mid;
                }
            }

            let (mut tx, mut ty) = (hi * ux, hi * uy);

            // Coordinate-descent polish:
            // - Orthogonal shapes (for `rect_packer`) minimize axis-aligned bbox area `w * h`.
            // - Angled shapes (triangles/wedges/gussets) minimize 2D Convex-Hull area so
            //   diagonal hypotenuses lock into near-100%-solid parallelograms!
            let eval_obj = |x: f32, y: f32| -> f32 {
                let bb = rot_shape_b.bbox();
                let x_min = ab.x_min.min(bb.x_min + x);
                let y_min = ab.y_min.min(bb.y_min + y);
                let x_max = ab.x_max.max(bb.x_max + x);
                let y_max = ab.y_max.max(bb.y_max + y);
                let w = x_max - x_min;
                let h = y_max - y_min;
                if !use_hull_obj {
                    w * h + 0.05 * (w + h) * diam
                } else {
                    let (xf, yf) = (x as f64, y as f64);
                    let mut pts = Vec::with_capacity(verts_a.len() + verts_b_rot.len());
                    pts.extend_from_slice(&verts_a);
                    for &(vx, vy) in &verts_b_rot {
                        pts.push((vx + xf, vy + yf));
                    }
                    let hull = convex_hull_ccw_f64(&pts);
                    let hull_a = polygon_area_abs_f64(&hull) as f32;
                    hull_a + 0.05 * (w * h)
                }
            };

            let mut cur_obj = eval_obj(tx, ty);
            for &step in &[8.0_f32, 2.0, 0.5, 0.1] {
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
                        let next_obj = eval_obj(nx, ny);
                        if next_obj + 1e-3 < cur_obj {
                            let cand = rot_shape_b
                                .transform_clone(&Transformation::from_translation((nx, ny)));
                            if !base_layout.cde().detect_poly_collision(&cand, &NoFilter) {
                                tx = nx;
                                ty = ny;
                                cur_obj = next_obj;
                                improved = true;
                            }
                        }
                    }
                    if !improved {
                        break;
                    }
                }
            }

            if cur_obj < best_objective {
                best_objective = cur_obj;
                best_internal_b = Some(DTransformation::new(rot_b, (tx, ty)));
            }
        }

        // For concave shapes (U-notches, C-hooks, L-pockets), radial ray-casting from (0,0)
        // can stop outside a pocket rim. Probe both:
        //  (a) exact feature-midpoint alignments between vertex X/Y bands (hits narrow slots
        //      dead-center regardless of clearance width), and
        //  (b) a lightweight 2D interior neighborhood grid,
        // then polish the best collision-free pocket seeds.
        if profile.hull_fill < 0.98 {
            let bb = rot_shape_b.bbox();
            let tx_lo = ab.x_min - bb.x_max;
            let tx_hi = ab.x_max - bb.x_min;
            let ty_lo = ab.y_min - bb.y_max;
            let ty_hi = ab.y_max - bb.y_min;
            let eval_obj_grid = |x: f32, y: f32| -> f32 {
                let x_min = ab.x_min.min(bb.x_min + x);
                let y_min = ab.y_min.min(bb.y_min + y);
                let x_max = ab.x_max.max(bb.x_max + x);
                let y_max = ab.y_max.max(bb.y_max + y);
                let w = x_max - x_min;
                let h = y_max - y_min;
                if !use_hull_obj {
                    w * h + 0.05 * (w + h) * diam
                } else {
                    let (xf, yf) = (x as f64, y as f64);
                    let mut pts = Vec::with_capacity(verts_a.len() + verts_b_rot.len());
                    pts.extend_from_slice(&verts_a);
                    for &(vx, vy) in &verts_b_rot {
                        pts.push((vx + xf, vy + yf));
                    }
                    let hull = convex_hull_ccw_f64(&pts);
                    let hull_a = polygon_area_abs_f64(&hull) as f32;
                    hull_a + 0.05 * (w * h)
                }
            };

            let unique_bands = |coords: Vec<f32>, tol: f32| -> Vec<f32> {
                let mut sorted = coords;
                sorted.sort_by(|a, b| a.total_cmp(b));
                let mut bands: Vec<f32> = Vec::new();
                for v in sorted {
                    if bands.last().is_none_or(|&prev| (v - prev).abs() > tol) {
                        bands.push(v);
                    }
                }
                bands
            };
            let band_midpoints = |bands: &[f32]| -> Vec<f32> {
                bands.windows(2).map(|w| 0.5 * (w[0] + w[1])).collect()
            };

            let tol_x = (ab.width() * 0.02).clamp(0.5, 4.0);
            let tol_y = (ab.height() * 0.02).clamp(0.5, 4.0);
            let ax_mids = band_midpoints(&unique_bands(
                verts_a.iter().map(|p| p.0 as f32).collect(),
                tol_x,
            ));
            let bx_mids = band_midpoints(&unique_bands(
                verts_b_rot.iter().map(|p| p.0 as f32).collect(),
                tol_x,
            ));
            let ay_mids = band_midpoints(&unique_bands(
                verts_a.iter().map(|p| p.1 as f32).collect(),
                tol_y,
            ));
            let by_mids = band_midpoints(&unique_bands(
                verts_b_rot.iter().map(|p| p.1 as f32).collect(),
                tol_y,
            ));

            const GRID_N: usize = 28;
            let mut xs: Vec<f32> = (0..=GRID_N)
                .map(|i| tx_lo + (i as f32 / GRID_N as f32) * (tx_hi - tx_lo))
                .collect();
            let mut ys: Vec<f32> = (0..=GRID_N)
                .map(|i| ty_lo + (i as f32 / GRID_N as f32) * (ty_hi - ty_lo))
                .collect();

            if ax_mids.len() <= 16 && bx_mids.len() <= 16 {
                for &ma in &ax_mids {
                    for &mb in &bx_mids {
                        let tx = ma - mb;
                        if tx >= tx_lo - 1.0 && tx <= tx_hi + 1.0 {
                            xs.push(tx);
                        }
                    }
                }
            }
            if ay_mids.len() <= 16 && by_mids.len() <= 16 {
                for &ma in &ay_mids {
                    for &mb in &by_mids {
                        let ty = ma - mb;
                        if ty >= ty_lo - 1.0 && ty <= ty_hi + 1.0 {
                            ys.push(ty);
                        }
                    }
                }
            }
            xs.sort_by(|a, b| a.total_cmp(b));
            xs.dedup_by(|a, b| (*a - *b).abs() < 0.2);
            ys.sort_by(|a, b| a.total_cmp(b));
            ys.dedup_by(|a, b| (*a - *b).abs() < 0.2);

            let mut pocket_seeds: Vec<(f32, f32, f32)> = Vec::new();
            for &gx in &xs {
                for &gy in &ys {
                    let cand = rot_shape_b
                        .transform_clone(&Transformation::from_translation((gx, gy)));
                    if !base_layout.cde().detect_poly_collision(&cand, &NoFilter) {
                        let sc = eval_obj_grid(gx, gy);
                        pocket_seeds.push((sc, gx, gy));
                    }
                }
            }
            pocket_seeds.sort_by(|a, b| a.0.total_cmp(&b.0));
            for &(mut cur_obj, mut tx, mut ty) in pocket_seeds.iter().take(4) {
                for &step in &[4.0_f32, 1.0, 0.25, 0.05] {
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
                            let next_obj = eval_obj_grid(nx, ny);
                            if next_obj + 1e-3 < cur_obj {
                                let cand = rot_shape_b
                                    .transform_clone(&Transformation::from_translation((nx, ny)));
                                if !base_layout.cde().detect_poly_collision(&cand, &NoFilter) {
                                    tx = nx;
                                    ty = ny;
                                    cur_obj = next_obj;
                                    improved = true;
                                }
                            }
                        }
                        if !improved {
                            break;
                        }
                    }
                }
                if cur_obj < best_objective {
                    best_objective = cur_obj;
                    best_internal_b = Some(DTransformation::new(rot_b, (tx, ty)));
                }
            }
        }
    }

    let best_dt_b = best_internal_b?;
    let mut verify_layout = base_layout;
    verify_layout.place_item(item, best_dt_b);
    if !verify_layout.is_collision_free() {
        return None;
    }

    let ext_snap = export_layout_snapshot(&verify_layout.save(), 0);
    if ext_snap.placed_items.len() != 2 {
        return None;
    }

    let raw_ext_a = DTransformation::from(ext_snap.placed_items[0].transformation.clone());
    let raw_ext_b = DTransformation::from(ext_snap.placed_items[1].transformation.clone());

    let (pts_a, ax0, ay0, aw, ah) = transform_ring_and_bbox(outer_ring, &raw_ext_a);
    let (pts_b, bx0, by0, bw, bh) = transform_ring_and_bbox(outer_ring, &raw_ext_b);

    let min_x = ax0.min(bx0);
    let min_y = ay0.min(by0);
    let max_x = (ax0 + aw).max(bx0 + bw);
    let max_y = (ay0 + ah).max(by0 + bh);
    let pair_w = (max_x - min_x).max(1e-3);
    let pair_h = (max_y - min_y).max(1e-3);

    // Shift both external transforms so the cluster's local bbox is `[0, pair_w] x [0, pair_h]`
    let shift_dt = DTransformation::new(0.0, (-min_x as f32, -min_y as f32));
    let member_a_local_dt = compose_child_world_transform(&raw_ext_a, &shift_dt);
    let member_b_local_dt = compose_child_world_transform(&raw_ext_b, &shift_dt);

    let mut combined_pts: Vec<(f64, f64)> = Vec::with_capacity(pts_a.len() + pts_b.len());
    for (x, y) in pts_a.into_iter().chain(pts_b.into_iter()) {
        combined_pts.push((x - min_x, y - min_y));
    }

    let hull_f64 = convex_hull_ccw_f64(&combined_pts);
    if hull_f64.len() < 3 {
        return None;
    }
    let pair_hull_area = polygon_area_abs_f64(&hull_f64).max(2.0 * profile.outer_area);
    let pair_hull_fill = ((2.0 * profile.outer_area) / pair_hull_area).clamp(0.0, 1.0);
    let pair_bbox_fill = ((2.0 * profile.outer_area) / (pair_w * pair_h)).clamp(0.0, 1.0);

    let convex_hull_ccw: Vec<(f32, f32)> = hull_f64
        .into_iter()
        .map(|(x, y)| (x as f32, y as f32))
        .collect();

    // Ensure `jagua-rs` accepts the convex hull polygon if used as a super-item
    let hull_points_jagua: Vec<Point> = convex_hull_ccw.iter().map(|&(x, y)| Point(x, y)).collect();
    if SPolygon::new(hull_points_jagua).is_err() {
        return None;
    }

    let rot_range = item.allowed_orientations().rotations();
    let pair_allow_rot_90 = profile.allow_rot_90
        && check_angle_allowed(rot_range, best_dt_b.rotation() + std::f32::consts::FRAC_PI_2);

    Some(PairClusterSpec {
        item_id: profile.item_id,
        member_a_local_dt,
        member_b_local_dt,
        bbox_width: pair_w,
        bbox_height: pair_h,
        pair_bbox_fill,
        convex_hull_ccw,
        pair_hull_fill,
        allow_rot_90: pair_allow_rot_90,
    })
}

/// For irregular jobs going to `sparrow`, replace pairs of acute/triangle items whose
/// interlocked 2-item convex hull has `pair_hull_fill >= 0.96` with Convex-Hull Super-Items
/// (`id = SUPER_ITEM_ID_BASE + item_id`), leaving up to 2 copies unpaired for corner gap-filling.
///
/// Returns `Some((modified_json_v2, paired_super_specs))` when at least 1 super-item was created.
pub fn build_sparrow_paired_json(
    main_json_v2: &str,
    demands_by_id: &HashMap<u64, usize>,
    classification: &BatchClassification,
    rotation_mode: Option<&str>,
) -> Result<Option<(String, HashMap<u64, PairClusterSpec>)>> {
    let mut super_specs: HashMap<u64, PairClusterSpec> = HashMap::new();
    let mut updated_demands = demands_by_id.clone();
    let mut extra_json_items: Vec<Value> = Vec::new();

    for (&item_id, spec) in &classification.pairs {
        let Some(prof) = classification.profiles.get(&item_id) else {
            continue;
        };
        let qty = demands_by_id.get(&item_id).copied().unwrap_or(0);
        // Only fuse into convex hull for `sparrow` when hull has < 4% dead space
        // and sufficient quantity exists to leave 2 singletons free for corner-filling.
        if spec.pair_hull_fill < 0.96 || prof.vertex_count > 4 || qty < 4 {
            continue;
        }

        let singletons_to_keep = 2.min(qty);
        let pair_count = (qty - singletons_to_keep) / 2;
        if pair_count == 0 {
            continue;
        }
        let rem_single = qty - 2 * pair_count;
        updated_demands.insert(item_id, rem_single);

        let super_id = SUPER_ITEM_ID_BASE + item_id;
        let super_pts: Vec<Value> = spec
            .convex_hull_ccw
            .iter()
            .map(|&(x, y)| json!([x, y]))
            .collect();

        let orientation = match rotation_mode {
            Some("continuous" | "free") => json!({ "rotation": { "mode": "continuous" } }),
            Some("grain_locked" | "grain") => {
                json!({ "rotation": { "mode": "discrete", "angles": [0.0, 180.0] } })
            }
            Some("none" | "fixed") => json!({ "rotation": { "mode": "discrete", "angles": [0.0] } }),
            Some("orthogonal" | "stepped_90") => {
                json!({ "rotation": { "mode": "stepped", "step": 90.0 } })
            }
            _ => json!({ "rotation": { "mode": "stepped", "step": 15.0 } }),
        };

        extra_json_items.push(json!({
            "id": super_id,
            "demand": pair_count,
            "shape": {
                "type": "simple_polygon",
                "data": super_pts
            },
            "orientation": orientation
        }));
        super_specs.insert(super_id, spec.clone());
    }

    if super_specs.is_empty() {
        return Ok(None);
    }

    let mut root: Value = serde_json::from_str(main_json_v2)?;
    if let Some(items) = root.get_mut("items").and_then(|v| v.as_array_mut()) {
        items.retain_mut(|item| {
            let id = item.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
            let q = updated_demands.get(&id).copied().unwrap_or(0);
            if q > 0 {
                if let Some(obj) = item.as_object_mut() {
                    obj.insert("demand".to_string(), json!(q));
                }
                true
            } else {
                false
            }
        });
        items.extend(extra_json_items);
    }

    Ok(Some((serde_json::to_string(&root)?, super_specs)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::nesting_engine::json_compat::normalize_sparrow_json_v2;

    #[test]
    fn pairs_l_brackets_into_compact_collision_free_rectangular_module() {
        let raw = r#"{
            "name": "l_pair_test",
            "strip_height": 1220.0,
            "items": [{
                "id": 2,
                "demand": 12,
                "allowed_orientations": [0.0, 90.0, 180.0, 270.0],
                "shape": {
                    "type": "simple_polygon",
                    "data": [[0.0, 0.0], [320.0, 0.0], [320.0, 75.0], [85.0, 75.0], [85.0, 240.0], [0.0, 240.0]]
                }
            }]
        }"#;

        let norm = normalize_sparrow_json_v2(raw, Some(1.0), None, Some("auto")).unwrap();
        let cls = analyze_and_pair_items(
            &norm.json_v2,
            &norm.outer_by_id,
            &norm.hole_areas_by_id,
            &norm.demands_by_id,
            norm.effective_separation as f32,
            true,
        )
        .unwrap();

        let prof = &cls.profiles[&2];
        assert!(prof.rectangularity < 0.51);
        let pair = cls.pairs.get(&2).expect("L-bracket should form an interlocked pair");
        // Interlocked pair bbox fill jumps from ~49.5% to >= 75%!
        assert!(
            pair.pair_bbox_fill > 0.74,
            "expected pair_bbox_fill > 0.74, got {:.3} ({:.1}x{:.1})",
            pair.pair_bbox_fill,
            pair.bbox_width,
            pair.bbox_height
        );
        assert!(!pair.member_a_local_dt.reflected);
        assert!(!pair.member_b_local_dt.reflected);
    }

    #[test]
    fn pairs_triangles_into_high_solidity_parallelogram() {
        let raw = r#"{
            "name": "tri_pair_test",
            "strip_height": 500.0,
            "items": [{
                "id": 5,
                "demand": 8,
                "allowed_orientations": [0.0, 90.0, 180.0, 270.0],
                "shape": {
                    "type": "simple_polygon",
                    "data": [[0.0, 0.0], [140.0, 35.0], [45.0, 130.0]]
                }
            }]
        }"#;

        let norm = normalize_sparrow_json_v2(raw, Some(1.0), None, Some("auto")).unwrap();
        let cls = analyze_and_pair_items(
            &norm.json_v2,
            &norm.outer_by_id,
            &norm.hole_areas_by_id,
            &norm.demands_by_id,
            norm.effective_separation as f32,
            true,
        )
        .unwrap();

        let pair = cls.pairs.get(&5).expect("triangle should form an interlocked parallelogram");
        assert!(
            pair.pair_hull_fill >= 0.96,
            "expected pair_hull_fill >= 0.96, got {:.4}",
            pair.pair_hull_fill
        );
    }

    #[test]
    fn pairs_bench1_abc011_triangle_and_abc013_u_bracket_collision_free_on_cdengine() {
        // abc-011: 100x60 right triangle; abc-013: 35x30 notched U-bracket
        let raw = r#"{
            "name": "bench1_pair_test",
            "strip_height": 1510.0,
            "items": [
                {
                    "id": 11,
                    "demand": 18,
                    "allowed_orientations": [0.0, 90.0, 180.0, 270.0],
                    "shape": {
                        "type": "simple_polygon",
                        "data": [[0.0, 0.0], [100.0, 0.0], [0.0, 60.0]]
                    }
                },
                {
                    "id": 13,
                    "demand": 100,
                    "allowed_orientations": [0.0, 90.0, 180.0, 270.0],
                    "shape": {
                        "type": "simple_polygon",
                        "data": [
                            [0.0, 0.0], [35.0, 0.0], [35.0, 30.0], [27.0, 30.0],
                            [27.0, 15.0], [15.0, 15.0], [15.0, 25.0], [8.0, 30.0], [0.0, 22.0]
                        ]
                    }
                }
            ]
        }"#;

        let verify_pair_cdengine = |json_v2: &str, item_id: u64, sep: f32, spec: &PairClusterSpec| {
            let ext_sp: ExtSPInstance = serde_json::from_str(json_v2).unwrap();
            let cfg = DEFAULT_SPARROW_CONFIG;
            let imp = Importer::new(
                cfg.cde_config,
                cfg.poly_simpl_tolerance,
                cfg.narrow_concavity_cutoff_ratio,
            )
            .with_min_item_separation(sep)
            .unwrap();
            let ext_item = ext_sp.items.iter().find(|it| it.base.id == item_id).unwrap();
            let item = imp.import_item(&ext_item.base, 0).unwrap();
            let rect = Rect::try_new(-200.0, -200.0, 500.0, 500.0).unwrap();
            let poly = SPolygon::try_from(rect).unwrap();
            let cont = Container::new(
                OriginalShape {
                    shape: poly,
                    pre_transform: DTransformation::empty(),
                    modify_mode: ShapeModifyMode::Deflate,
                    modify_config: ShapeModifyConfig {
                        offset: None,
                        simplify_tolerance: None,
                        narrow_concavity_cutoff: None,
                    },
                },
                vec![],
                cfg.cde_config,
            )
            .unwrap();
            let mut layout = Layout::new(cont);
            // Convert external local DTransformation back into internal CDEngine transform:
            // T_internal = T_ext ∘ T_pre^{-1}
            let pre_inv = item.shape_orig().pre_transform.compose().inverse();
            let int_a = pre_inv
                .clone()
                .transform_from_decomposed(&spec.member_a_local_dt)
                .decompose();
            let int_b = pre_inv
                .transform_from_decomposed(&spec.member_b_local_dt)
                .decompose();
            layout.place_item(&item, int_a);
            layout.place_item(&item, int_b);
            assert!(
                layout.is_collision_free(),
                "item {} pair must have 0 collisions on jagua-rs CDEngine at sep={}",
                item_id,
                sep
            );
        };

        // 1) At sep=1.0mm: BOTH abc-011 (triangle) and abc-013 (U-bracket, 8mm prong in 12mm slot) pair cleanly
        let norm1 = normalize_sparrow_json_v2(raw, Some(1.0), None, Some("auto")).unwrap();
        let cls1 = analyze_and_pair_items(
            &norm1.json_v2,
            &norm1.outer_by_id,
            &norm1.hole_areas_by_id,
            &norm1.demands_by_id,
            norm1.effective_separation as f32,
            true,
        )
        .unwrap();

        let p11_s1 = cls1.pairs.get(&11).expect("abc-011 must pair at sep=1.0mm");
        assert!(p11_s1.pair_bbox_fill > 0.95);
        assert!(!p11_s1.member_a_local_dt.reflected && !p11_s1.member_b_local_dt.reflected);
        verify_pair_cdengine(&norm1.json_v2, 11, 1.0, p11_s1);

        let p13_s1 = cls1.pairs.get(&13).expect("abc-013 U-bracket must pair at sep=1.0mm");
        assert!(
            p13_s1.pair_hull_fill > cls1.profiles[&13].hull_fill,
            "abc-013 interlocked pair hull fill ({:.4}) must exceed single ({:.4})",
            p13_s1.pair_hull_fill,
            cls1.profiles[&13].hull_fill
        );
        assert!(!p13_s1.member_a_local_dt.reflected && !p13_s1.member_b_local_dt.reflected);
        verify_pair_cdengine(&norm1.json_v2, 13, 1.0, p13_s1);

        // 2) At sep=2.0mm: abc-011 pairs with >95% bbox fill & 0 collisions; abc-013's 8mm prong
        //    has 0mm slack inside its 12mm U-slot at 2.0mm separation (8 + 2*2 == 12), so
        //    safety check never emits a colliding pair.
        let norm2 = normalize_sparrow_json_v2(raw, Some(2.0), None, Some("auto")).unwrap();
        let cls2 = analyze_and_pair_items(
            &norm2.json_v2,
            &norm2.outer_by_id,
            &norm2.hole_areas_by_id,
            &norm2.demands_by_id,
            norm2.effective_separation as f32,
            true,
        )
        .unwrap();
        let p11_s2 = cls2.pairs.get(&11).expect("abc-011 must pair at sep=2.0mm");
        assert!(p11_s2.pair_bbox_fill > 0.94);
        assert!(!p11_s2.member_a_local_dt.reflected && !p11_s2.member_b_local_dt.reflected);
        verify_pair_cdengine(&norm2.json_v2, 11, 2.0, p11_s2);
        if let Some(p13_s2) = cls2.pairs.get(&13) {
            assert!(!p13_s2.member_a_local_dt.reflected && !p13_s2.member_b_local_dt.reflected);
            verify_pair_cdengine(&norm2.json_v2, 13, 2.0, p13_s2);
        }
    }

    #[test]
    fn pair_cluster_forbids_90deg_rotation_when_it_would_produce_disallowed_180deg_member() {
        // Discrete orientations allow 0, 90, 270 ONLY (no 180°).
        let raw = r#"{
            "name": "no_180_discrete_test",
            "strip_height": 1000.0,
            "items": [{
                "id": 9,
                "demand": 4,
                "allowed_orientations": [0.0, 90.0, 270.0],
                "shape": {
                    "type": "simple_polygon",
                    "data": [[0.0, 0.0], [100.0, 0.0], [0.0, 60.0]]
                }
            }]
        }"#;
        let norm = normalize_sparrow_json_v2(raw, Some(2.0), None, None).unwrap();
        let cls = analyze_and_pair_items(
            &norm.json_v2,
            &norm.outer_by_id,
            &norm.hole_areas_by_id,
            &norm.demands_by_id,
            norm.effective_separation as f32,
            true,
        )
        .unwrap();
        let prof = &cls.profiles[&9];
        assert!(prof.allow_rot_90);
        assert!(!prof.allow_rot_180);
        if let Some(pair) = cls.pairs.get(&9) {
            let b_deg = pair.member_b_local_dt.rotation().to_degrees().rem_euclid(360.0);
            if (b_deg - 90.0).abs() < 1.0 {
                assert!(
                    !pair.allow_rot_90,
                    "a pair with member B at 90° must not allow +90° cluster rotation when 180° is disallowed"
                );
            }
        }
    }
}
