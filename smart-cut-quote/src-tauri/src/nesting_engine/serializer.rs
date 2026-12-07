//! JSON output serialization for nesting results (`jagua-rs` v2.0 + Part-in-Hole)

use super::hole_nester::{compose_child_world_transform, transform_ring_and_bbox, HoleChildPlacement};
use super::pair_cluster::PairClusterSpec;
use jagua_rs::geometry::DTransformation;
use jagua_rs::io::export::export_layout_snapshot;
use jagua_rs::probs::spp::entities::{SPInstance, SPSolution};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NestingOutput {
    pub instance_name: String,
    pub strip_width: f64,
    pub strip_height: f64,
    pub total_items_placed: usize,
    pub layouts: Vec<PlacedItem>,
    /// True net material utilization ratio (0.0 - 1.0), subtracting hole areas
    pub utilization: f64,
    pub computation_time_secs: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub items_requested: Option<usize>,
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    pub unplaced_item_ids: Vec<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub svg_string: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub multi_bin_result: Option<super::MultiBinResult>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub solver_used: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub paired_items_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub shared_cut_length_mm: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub common_line_enabled: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlacedItem {
    pub item_id: usize,
    pub rotation_degrees: f64,
    pub position_x: f64,
    pub position_y: f64,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub reflected: bool,
    #[serde(default)]
    pub ext_transform: bool,
    /// Present when this item was nested inside the interior hole of a host item
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nested_in_hole_of: Option<usize>,
    #[serde(default)]
    pub bbox_x_min: f64,
    #[serde(default)]
    pub bbox_y_min: f64,
    #[serde(default)]
    pub bbox_width: f64,
    #[serde(default)]
    pub bbox_height: f64,
    #[serde(default)]
    pub net_area: f64,
}

impl NestingOutput {
    #[allow(clippy::too_many_arguments)]
    pub fn from_solution_with_holes(
        solution: &SPSolution,
        _instance: &SPInstance,
        instance_name: String,
        computation_time: Duration,
        hole_areas_by_id: &HashMap<u64, f64>,
        outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
        initial_demands_by_id: &HashMap<u64, usize>,
        hole_placements: &[HoleChildPlacement],
        original_strip_height: f64,
        y_margin_offset: f64,
        x_shift: f64,
    ) -> (Self, Vec<(usize, Vec<(f64, f64)>)>) {
        let strip_width = solution.strip_width() as f64 + 2.0 * x_shift;
        let strip_height = original_strip_height;

        let snapshot = solution.layout_snapshot();
        let ext_layout = export_layout_snapshot(snapshot, 0);

        let mut layouts = Vec::with_capacity(ext_layout.placed_items.len() + hole_placements.len());
        let mut placed_net_area_sum = 0.0_f64;
        let mut host_seen_counts: HashMap<u64, usize> = HashMap::new();
        let mut svg_child_polygons: Vec<(usize, Vec<(f64, f64)>)> = Vec::new();

        for (pi, ext_pi) in snapshot
            .placed_items()
            .values()
            .zip(ext_layout.placed_items.iter())
        {
            let ext_id = ext_pi.item_id;
            let item_id = ext_id as usize;
            let copy_idx = {
                let entry = host_seen_counts.entry(ext_id).or_insert(0);
                let current = *entry;
                *entry += 1;
                current
            };

            let outer_area = pi.item().area() as f64;
            let hole_area = hole_areas_by_id.get(&ext_id).copied().unwrap_or(0.0);
            let net_area = (outer_area - hole_area).max(0.0);
            placed_net_area_sum += net_area;

            let bbox = pi.shape().bbox();
            let (tx, ty) = ext_pi.transformation.translation;
            let host_tx = tx as f64 + x_shift;
            let host_ty = ty as f64 + y_margin_offset;

            layouts.push(PlacedItem {
                item_id,
                rotation_degrees: ext_pi.transformation.rotation as f64,
                position_x: host_tx,
                position_y: host_ty,
                reflected: ext_pi.transformation.reflected,
                ext_transform: true,
                nested_in_hole_of: None,
                bbox_x_min: bbox.x_min as f64 + x_shift,
                bbox_y_min: bbox.y_min as f64 + y_margin_offset,
                bbox_width: bbox.width() as f64,
                bbox_height: bbox.height() as f64,
                net_area,
            });

            // Compose any Part-in-Hole children assigned to `(ext_id, copy_idx)`
            // Note: For SVG `<g id="hole_children">` inside `s_layout_to_svg`,
            // `s_layout_to_svg` renders in strip space (before `x_shift` / `y_margin_offset`),
            // while exported `PlacedItem` coordinates include `x_shift` and `y_margin_offset`.
            let host_strip_dtransf = DTransformation::from(ext_pi.transformation.clone());
            let host_sheet_dtransf = DTransformation::new(
                ext_pi.transformation.rotation.to_radians(),
                (host_tx as f32, host_ty as f32),
            )
            .with_reflection(ext_pi.transformation.reflected);

            for child in hole_placements
                .iter()
                .filter(|hp| hp.host_item_id == ext_id && hp.host_copy_idx == copy_idx)
            {
                let world_sheet_dt =
                    compose_child_world_transform(&child.local_ext_dtransf, &host_sheet_dtransf);
                let world_strip_dt =
                    compose_child_world_transform(&child.local_ext_dtransf, &host_strip_dtransf);

                let empty_ring = Vec::new();
                let child_ring = outer_by_id.get(&child.child_item_id).unwrap_or(&empty_ring);
                let (_, bx_min, by_min, bw, bh) =
                    transform_ring_and_bbox(child_ring, &world_sheet_dt);
                let (strip_pts, _, _, _, _) =
                    transform_ring_and_bbox(child_ring, &world_strip_dt);

                if !strip_pts.is_empty() {
                    svg_child_polygons.push((child.child_item_id as usize, strip_pts));
                }

                let (ctx, cty) = world_sheet_dt.translation();
                placed_net_area_sum += child.child_net_area;

                layouts.push(PlacedItem {
                    item_id: child.child_item_id as usize,
                    rotation_degrees: world_sheet_dt.rotation().to_degrees() as f64,
                    position_x: ctx as f64,
                    position_y: cty as f64,
                    reflected: world_sheet_dt.reflected,
                    ext_transform: true,
                    nested_in_hole_of: Some(item_id),
                    bbox_x_min: bx_min,
                    bbox_y_min: by_min,
                    bbox_width: bw,
                    bbox_height: bh,
                    net_area: child.child_net_area,
                });
            }
        }

        let total_items_placed = layouts.len();
        let strip_area = strip_width * strip_height;
        let utilization = if strip_area > 0.0 {
            placed_net_area_sum / strip_area
        } else {
            0.0
        };

        let total_requested: usize = initial_demands_by_id.values().sum();
        let status = if total_items_placed < total_requested {
            Some("partial".to_string())
        } else {
            Some("complete".to_string())
        };

        let mut placed_counts: HashMap<u64, usize> = HashMap::new();
        for placed_item in &layouts {
            *placed_counts.entry(placed_item.item_id as u64).or_insert(0) += 1;
        }

        let mut unplaced_item_ids = Vec::new();
        let mut sorted_ids: Vec<u64> = initial_demands_by_id.keys().copied().collect();
        sorted_ids.sort_unstable();
        for ext_id in sorted_ids {
            let requested_qty = initial_demands_by_id[&ext_id];
            let placed_qty = placed_counts.get(&ext_id).copied().unwrap_or(0);
            let unplaced_qty = requested_qty.saturating_sub(placed_qty);
            for _ in 0..unplaced_qty {
                unplaced_item_ids.push(ext_id as usize);
            }
        }

        (
            Self {
                instance_name,
                strip_width,
                strip_height,
                total_items_placed,
                layouts,
                utilization,
                computation_time_secs: computation_time.as_secs_f64(),
                status,
                items_requested: Some(total_requested),
                unplaced_item_ids,
                svg_string: None,
                multi_bin_result: None,
                solver_used: None,
                paired_items_count: None,
                shared_cut_length_mm: None,
                common_line_enabled: None,
            },
            svg_child_polygons,
        )
    }

    /// Expand any synthetic `SparrowSuperItem` placements (`item_id >= SUPER_ITEM_ID_BASE`)
    /// back into their 2 real underlying `PlacedItem`s.
    pub fn expand_super_items(
        &mut self,
        super_specs: &HashMap<u64, PairClusterSpec>,
        outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
        hole_areas_by_id: &HashMap<u64, f64>,
        initial_demands_by_id: &HashMap<u64, usize>,
    ) {
        if super_specs.is_empty() {
            return;
        }
        let mut expanded = Vec::with_capacity(self.layouts.len() * 2);
        let mut paired_count = 0usize;
        let mut net_sum = 0.0_f64;

        for p in self.layouts.drain(..) {
            let ext_id = p.item_id as u64;
            if let Some(spec) = super_specs.get(&ext_id) {
                let cluster_dt = DTransformation::new(
                    (p.rotation_degrees as f32).to_radians(),
                    (p.position_x as f32, p.position_y as f32),
                )
                .with_reflection(p.reflected);

                let orig_id = spec.item_id;
                let empty_ring = Vec::new();
                let ring = outer_by_id.get(&orig_id).unwrap_or(&empty_ring);
                let outer_a = super::polygon_area_f32(ring);
                let hole_a = hole_areas_by_id.get(&orig_id).copied().unwrap_or(0.0);
                let single_net = (outer_a - hole_a).max(0.0);

                for local_dt in [&spec.member_a_local_dt, &spec.member_b_local_dt] {
                    let world_dt = compose_child_world_transform(local_dt, &cluster_dt);
                    let (_, bx, by, bw, bh) = transform_ring_and_bbox(ring, &world_dt);
                    let (tx, ty) = world_dt.translation();
                    net_sum += single_net;
                    expanded.push(PlacedItem {
                        item_id: orig_id as usize,
                        rotation_degrees: world_dt.rotation().to_degrees() as f64,
                        position_x: tx as f64,
                        position_y: ty as f64,
                        reflected: world_dt.reflected,
                        ext_transform: true,
                        nested_in_hole_of: None,
                        bbox_x_min: bx,
                        bbox_y_min: by,
                        bbox_width: bw,
                        bbox_height: bh,
                        net_area: single_net,
                    });
                }
                paired_count += 2;
            } else {
                net_sum += p.net_area;
                expanded.push(p);
            }
        }

        self.layouts = expanded;
        self.total_items_placed = self.layouts.len();
        let strip_area = self.strip_width * self.strip_height;
        if strip_area > 0.0 {
            self.utilization = net_sum / strip_area;
        }
        if paired_count > 0 {
            self.paired_items_count = Some(paired_count);
        }

        let total_requested: usize = initial_demands_by_id.values().sum();
        self.items_requested = Some(total_requested);
        self.status = Some(if self.total_items_placed < total_requested {
            "partial".to_string()
        } else {
            "complete".to_string()
        });

        let mut placed_counts: HashMap<u64, usize> = HashMap::new();
        for p in &self.layouts {
            *placed_counts.entry(p.item_id as u64).or_insert(0) += 1;
        }
        let mut unplaced = Vec::new();
        let mut sorted_ids: Vec<u64> = initial_demands_by_id.keys().copied().collect();
        sorted_ids.sort_unstable();
        for id in sorted_ids {
            let req = initial_demands_by_id[&id];
            let got = placed_counts.get(&id).copied().unwrap_or(0);
            for _ in 0..req.saturating_sub(got) {
                unplaced.push(id as usize);
            }
        }
        self.unplaced_item_ids = unplaced;
    }
}
