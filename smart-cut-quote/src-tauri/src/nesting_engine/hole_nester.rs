//! Phase 3: Two-Stage Recursive Part-in-Hole Nester
//!
//! Converts qualifying interior cutouts (`holes`) of large host parts into
//! deflated `jagua-rs` `Container` instances (`ShapeModifyMode::Deflate`,
//! powered by `geo::Buffer` / `i_overlay`) and packs smaller items inside
//! those cutouts using `jagua-rs` `CDEngine` before main-sheet optimization.

use anyhow::Result;
use jagua_rs::collision_detection::hazards::filter::NoFilter;
use jagua_rs::entities::{Container, Item, Layout};
use jagua_rs::geometry::geo_enums::RotationRange;
use jagua_rs::geometry::geo_traits::Transformable;
use jagua_rs::geometry::shape_modification::{ShapeModifyConfig, ShapeModifyMode};
use jagua_rs::geometry::{DTransformation, OriginalShape, Transformation};
use jagua_rs::io::export::export_layout_snapshot;
use jagua_rs::io::ext_repr::ExtSPolygon;
use jagua_rs::io::import::{import_simple_polygon, Importer};
use jagua_rs::probs::spp::io::ext_repr::ExtSPInstance;
use log::info;
use sparrow::config::DEFAULT_SPARROW_CONFIG;
use std::collections::HashMap;
use std::sync::Arc;

/// Minimum usable hole area (mm²) after deflation worth attempting part-in-hole
const MIN_DEFLATED_HOLE_AREA_MM2: f32 = 900.0; // ~30x30mm

/// Represents a child item packed inside a specific host item copy's interior hole
#[derive(Debug, Clone)]
pub struct HoleChildPlacement {
    pub host_item_id: u64,
    pub host_copy_idx: usize,
    pub child_item_id: u64,
    /// External transformation of the child in the host item's original DXF coordinate frame
    pub local_ext_dtransf: DTransformation,
    pub child_net_area: f64,
}

#[derive(Debug, Clone)]
pub struct HoleNestingPlan {
    pub placements: Vec<HoleChildPlacement>,
    pub remaining_demands: HashMap<u64, usize>,
}

/// Pre-nest smaller items inside large interior holes of host items.
pub fn pre_nest_parts_in_holes(
    json_v2: &str,
    holes_by_id: &HashMap<u64, Vec<Vec<(f32, f32)>>>,
    hole_areas_by_id: &HashMap<u64, f64>,
    initial_demands: &HashMap<u64, usize>,
    effective_separation: f32,
) -> Result<HoleNestingPlan> {
    let mut remaining_demands = initial_demands.clone();

    if holes_by_id.is_empty() || initial_demands.len() < 2 {
        return Ok(HoleNestingPlan {
            placements: Vec::new(),
            remaining_demands,
        });
    }

    let ext_sp: ExtSPInstance = serde_json::from_str(json_v2)?;
    let sparrow_cfg = DEFAULT_SPARROW_CONFIG;
    let importer = Importer::new(
        sparrow_cfg.cde_config,
        sparrow_cfg.poly_simpl_tolerance,
        sparrow_cfg.narrow_concavity_cutoff_ratio,
    )
    .with_min_item_separation(effective_separation)?;

    let mut imported_items: Vec<Arc<Item>> = Vec::new();
    for (idx, ext_item) in ext_sp.items.iter().enumerate() {
        if ext_item.demand > 0 {
            imported_items.push(importer.import_item(&ext_item.base, idx)?);
        }
    }

    if imported_items.len() < 2 {
        return Ok(HoleNestingPlan {
            placements: Vec::new(),
            remaining_demands,
        });
    }

    // Deflate hole wall by 0.5 * separation (matching child inflation of 0.5 * sep => full `sep` gap)
    // plus a small pierce lead-in safety margin so the hole's laser pierce never nicks the child.
    let lead_in_margin = (0.25 * effective_separation).clamp(0.5, 2.5);
    let hole_wall_deflation = 0.5 * effective_separation + lead_in_margin;

    // Sort potential host items by outer area descending so largest hosts are filled first
    let mut host_items: Vec<Arc<Item>> = imported_items
        .iter()
        .filter(|it| holes_by_id.contains_key(&it.external_id()))
        .cloned()
        .collect();
    host_items.sort_by(|a, b| b.area().total_cmp(&a.area()));

    // Pre-build Candidate Child list sorted by net area descending
    let mut child_candidates: Vec<(Arc<Item>, f64)> = imported_items
        .iter()
        .map(|it| {
            let ext_id = it.external_id();
            let hole_a = hole_areas_by_id.get(&ext_id).copied().unwrap_or(0.0);
            let net_a = (it.area() as f64 - hole_a).max(0.0);
            (it.clone(), net_a)
        })
        .collect();
    child_candidates.sort_by(|a, b| b.1.total_cmp(&a.1));

    let mut all_hole_placements = Vec::new();

    for host in &host_items {
        let host_id = host.external_id();
        let host_qty = remaining_demands.get(&host_id).copied().unwrap_or(0);
        if host_qty == 0 {
            continue;
        }

        let Some(raw_holes) = holes_by_id.get(&host_id) else {
            continue;
        };

        // Pre-construct deflated `Container`s for each viable hole of this host item
        let mut hole_containers: Vec<Container> = Vec::new();
        for ring in raw_holes {
            let Ok(hole_spoly) = import_simple_polygon(&ExtSPolygon(ring.clone())) else {
                continue;
            };
            let orig_hole = OriginalShape {
                shape: hole_spoly,
                pre_transform: DTransformation::empty(),
                modify_mode: ShapeModifyMode::Deflate,
                modify_config: ShapeModifyConfig {
                    offset: Some(hole_wall_deflation),
                    simplify_tolerance: None,
                    narrow_concavity_cutoff: None,
                },
            };
            if let Ok(cont) = Container::new(orig_hole, vec![], sparrow_cfg.cde_config) {
                if cont.outer_cd().area() >= MIN_DEFLATED_HOLE_AREA_MM2 {
                    hole_containers.push(cont);
                }
            }
        }

        if hole_containers.is_empty() {
            continue;
        }

        for copy_idx in 0..host_qty {
            for hole_cont in &hole_containers {
                let hole_cd_area = hole_cont.outer_cd().area();
                let hole_cd_diam = hole_cont.outer_cd().diameter();
                let mut layout = Layout::new(hole_cont.clone());
                let mut used_area = 0.0_f32;

                // Greedily pack largest fitting candidate children into this hole
                for (child_item, _child_net_area) in &child_candidates {
                    let child_id = child_item.external_id();
                    // Prevent self-nesting or nesting an item larger than the host
                    if child_id == host_id || child_item.area() >= host.area() {
                        continue;
                    }

                    loop {
                        let avail = remaining_demands.get(&child_id).copied().unwrap_or(0);
                        if avail == 0 {
                            break;
                        }
                        let child_cd_area = child_item.shape_cd().area();
                        if used_area + child_cd_area > hole_cd_area * 0.96
                            || child_item.shape_cd().diameter() > hole_cd_diam
                        {
                            break;
                        }

                        if let Some(best_dtransf) =
                            find_feasible_hole_placement(&layout, child_item)
                        {
                            layout.place_item(child_item, best_dtransf);
                            debug_assert!(layout.is_collision_free());
                            used_area += child_cd_area;
                            *remaining_demands.get_mut(&child_id).unwrap() -= 1;
                        } else {
                            break;
                        }
                    }
                }

                if !layout.is_empty() {
                    let snapshot = layout.save();
                    let ext_layout = export_layout_snapshot(&snapshot, 0);
                    for ext_pi in ext_layout.placed_items {
                        let child_id = ext_pi.item_id;
                        let hole_a = hole_areas_by_id.get(&child_id).copied().unwrap_or(0.0);
                        let outer_a = imported_items
                            .iter()
                            .find(|i| i.external_id() == child_id)
                            .map(|i| i.area() as f64)
                            .unwrap_or(0.0);
                        all_hole_placements.push(HoleChildPlacement {
                            host_item_id: host_id,
                            host_copy_idx: copy_idx,
                            child_item_id: child_id,
                            local_ext_dtransf: DTransformation::from(ext_pi.transformation),
                            child_net_area: (outer_a - hole_a).max(0.0),
                        });
                    }
                }
            }
        }
    }

    if !all_hole_placements.is_empty() {
        info!(
            "[PART-IN-HOLE] Nested {} child part(s) inside interior cutouts before main-sheet packing",
            all_hole_placements.len()
        );
    }

    Ok(HoleNestingPlan {
        placements: all_hole_placements,
        remaining_demands,
    })
}

/// Search candidate angles and a 16x16 spatial grid + coordinate-descent polish
/// to find the bottom-leftmost collision-free placement of `item` inside `layout`.
fn find_feasible_hole_placement(layout: &Layout, item: &Arc<Item>) -> Option<DTransformation> {
    let hole_bbox = layout.container().outer_cd().bbox();
    let angles: Vec<f32> = match item.allowed_orientations().rotations() {
        RotationRange::None => vec![0.0],
        RotationRange::Discrete(list) => {
            if list.len() > 24 {
                let step = list.len() / 24;
                list.iter().step_by(step.max(1)).copied().collect()
            } else {
                list.clone()
            }
        }
        RotationRange::Continuous => (0..24)
            .map(|k| (k as f32) * std::f32::consts::TAU / 24.0)
            .collect(),
    };

    const GRID_STEPS: usize = 15;
    let mut best_score = f32::INFINITY;
    let mut best_pose: Option<(f32, f32, f32)> = None;

    for &rot in &angles {
        let rot_shape = item
            .shape_cd()
            .transform_clone(&Transformation::from_rotation(rot));
        let rb = rot_shape.bbox();

        if rb.width() > hole_bbox.width() || rb.height() > hole_bbox.height() {
            continue;
        }

        let tx_min = hole_bbox.x_min - rb.x_min;
        let tx_max = hole_bbox.x_max - rb.x_max;
        let ty_min = hole_bbox.y_min - rb.y_min;
        let ty_max = hole_bbox.y_max - rb.y_max;

        if tx_min > tx_max || ty_min > ty_max {
            continue;
        }

        for gx in 0..=GRID_STEPS {
            let fx = (gx as f32) / (GRID_STEPS as f32);
            let tx = tx_min + fx * (tx_max - tx_min);

            // Early prune if even minimum possible score at this tx cannot beat best_score
            if (tx + rb.x_min) + 0.25 * (ty_min + rb.y_min) >= best_score {
                continue;
            }

            for gy in 0..=GRID_STEPS {
                let fy = (gy as f32) / (GRID_STEPS as f32);
                let ty = ty_min + fy * (ty_max - ty_min);
                let score = (tx + rb.x_min) + 0.25 * (ty + rb.y_min);
                if score >= best_score {
                    continue;
                }

                let candidate_poly =
                    rot_shape.transform_clone(&Transformation::from_translation((tx, ty)));
                if !layout.cde().detect_poly_collision(&candidate_poly, &NoFilter) {
                    best_score = score;
                    best_pose = Some((rot, tx, ty));
                    break; // Since gy increases monotonically, first valid gy is best for this gx
                }
            }
        }
    }

    let (rot, mut tx, mut ty) = best_pose?;
    let rot_shape = item
        .shape_cd()
        .transform_clone(&Transformation::from_rotation(rot));

    // Local coordinate-descent polish toward bottom-left to pack multiple children tightly
    for &step in &[4.0_f32, 1.0_f32, 0.25_f32] {
        loop {
            let mut moved = false;
            let try_left =
                rot_shape.transform_clone(&Transformation::from_translation((tx - step, ty)));
            if !layout.cde().detect_poly_collision(&try_left, &NoFilter) {
                tx -= step;
                moved = true;
            }
            let try_down =
                rot_shape.transform_clone(&Transformation::from_translation((tx, ty - step)));
            if !layout.cde().detect_poly_collision(&try_down, &NoFilter) {
                ty -= step;
                moved = true;
            }
            if !moved {
                break;
            }
        }
    }

    Some(DTransformation::new(rot, (tx, ty)))
}

/// Compose a child's hole-local external transform with its host's sheet external transform:
/// `T_world = T_host ∘ T_local`
pub fn compose_child_world_transform(
    local_ext_dtransf: &DTransformation,
    host_sheet_dtransf: &DTransformation,
) -> DTransformation {
    Transformation::empty()
        .transform_from_decomposed(local_ext_dtransf)
        .transform_from_decomposed(host_sheet_dtransf)
        .decompose()
}

/// Transform a polygon ring `[(f32, f32)]` by a decomposed external transformation
/// and return `(transformed_points_f64, bbox_x_min, bbox_y_min, bbox_width, bbox_height)`.
pub fn transform_ring_and_bbox(
    ring: &[(f32, f32)],
    dtransf: &DTransformation,
) -> (Vec<(f64, f64)>, f64, f64, f64, f64) {
    if ring.is_empty() {
        return (Vec::new(), 0.0, 0.0, 0.0, 0.0);
    }
    let rot = dtransf.rotation() as f64;
    let cos_r = rot.cos();
    let sin_r = rot.sin();
    let (tx, ty) = dtransf.translation();
    let (tx, ty) = (tx as f64, ty as f64);
    let refl = dtransf.reflected;

    let mut out = Vec::with_capacity(ring.len());
    let mut x_min = f64::INFINITY;
    let mut y_min = f64::INFINITY;
    let mut x_max = f64::NEG_INFINITY;
    let mut y_max = f64::NEG_INFINITY;

    for &(px, py) in ring {
        let x0 = px as f64;
        let y0 = if refl { -(py as f64) } else { py as f64 };
        let wx = x0 * cos_r - y0 * sin_r + tx;
        let wy = x0 * sin_r + y0 * cos_r + ty;
        x_min = x_min.min(wx);
        y_min = y_min.min(wy);
        x_max = x_max.max(wx);
        y_max = y_max.max(wy);
        out.push((wx, wy));
    }

    (out, x_min, y_min, (x_max - x_min).max(0.0), (y_max - y_min).max(0.0))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::nesting_engine::json_compat::normalize_sparrow_json_v2;

    #[test]
    fn nests_smaller_gussets_inside_flange_holes_collision_free() {
        let raw = r#"{
            "name": "hole_unit_test",
            "strip_height": 600.0,
            "items": [
                {
                    "id": 0,
                    "demand": 2,
                    "allowed_orientations": [0.0, 90.0, 180.0, 270.0],
                    "shape": {
                        "type": "polygon",
                        "data": {
                            "outer": [[0.0, 0.0], [300.0, 0.0], [300.0, 300.0], [0.0, 300.0]],
                            "inner": [[[40.0, 40.0], [260.0, 40.0], [260.0, 260.0], [40.0, 260.0]]]
                        }
                    }
                },
                {
                    "id": 1,
                    "demand": 3,
                    "allowed_orientations": [0.0, 90.0, 180.0, 270.0],
                    "shape": {
                        "type": "simple_polygon",
                        "data": [[0.0, 0.0], [80.0, 0.0], [80.0, 80.0], [0.0, 80.0]]
                    }
                }
            ]
        }"#;

        let norm = normalize_sparrow_json_v2(raw, Some(2.0), None, Some("auto")).unwrap();
        let plan = pre_nest_parts_in_holes(
            &norm.json_v2,
            &norm.holes_by_id,
            &norm.hole_areas_by_id,
            &norm.demands_by_id,
            norm.effective_separation as f32,
        )
        .unwrap();

        // All 3 copies of the 80x80mm square fit inside the 220x220mm hole(s)!
        assert_eq!(plan.placements.len(), 3);
        assert_eq!(plan.remaining_demands[&1], 0);
        assert_eq!(plan.remaining_demands[&0], 2);
    }
}
