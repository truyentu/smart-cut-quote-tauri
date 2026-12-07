//! JSON Compatibility, Geometry Extraction & Smart Orientation Layer (`jagua-rs` v2.0)
//!
//! Normalizes legacy (`v0.6`) and modern (`v2.0`) nesting JSON inputs:
//! 1. Extracts interior `holes` and `outer` rings (preserving CCW winding) for
//!    Two-Stage Part-in-Hole nesting and exact Shoelace net-area calculation.
//! 2. Supports smart `"auto"` per-item rotation mode: assigns `stepped: 90°` to
//!    orthogonal & quasi-orthogonal rectilinear parts (`>= 78%` axis-aligned perimeter
//!    AND `>= 78%` rectangularity, e.g. chamfered/filleted plates) and `stepped: 15°`
//!    to triangles, V-chevrons, deep concave L-brackets (`rectangularity < 0.78`),
//!    and curved parts. Keeps strict `>= 96%` rectilinear check for pure-rect fast-paths.
//! 3. Provides `rebuild_json_v2_with_demands` for iterative Multi-Sheet and
//!    post-Part-in-Hole sub-instances.

use anyhow::{Context, Result};
use serde_json::{json, Map, Value};
use std::collections::HashMap;

#[derive(Debug, Clone)]
pub struct NormalizedInput {
    /// Clean JSON string conforming strictly to `jagua-rs` v2.0 `ExtSPInstance`
    pub json_v2: String,
    /// Map of external item ID -> sum of interior hole areas (mm²)
    pub hole_areas_by_id: HashMap<u64, f64>,
    /// Map of external item ID -> list of CCW interior hole rings (original DXF coords)
    pub holes_by_id: HashMap<u64, Vec<Vec<(f32, f32)>>>,
    /// Map of external item ID -> CCW outer ring (original DXF coords)
    pub outer_by_id: HashMap<u64, Vec<(f32, f32)>>,
    /// Map of external item ID -> requested demand quantity
    pub demands_by_id: HashMap<u64, usize>,
    /// Original full strip/sheet height requested by caller (mm)
    pub original_strip_height: f64,
    /// Usable strip height sent to `jagua-rs` after subtracting extra top/bottom margin
    pub usable_strip_height: f64,
    /// Vertical offset applied to shift items inside top/bottom `sheet_margin` (mm)
    pub y_margin_offset: f64,
    /// Horizontal offset applied per sheet when `sheet_margin` exceeds `0.5 * separation`
    pub x_margin_offset: f64,
    /// Effective `min_item_separation` passed to `jagua-rs` (mm)
    pub effective_separation: f64,
}

fn extract_ring_f64(ring_val: &Value) -> Vec<(f64, f64)> {
    let Some(arr) = ring_val.as_array() else {
        return Vec::new();
    };
    let mut pts: Vec<(f64, f64)> = arr
        .iter()
        .filter_map(|p| {
            let c = p.as_array()?;
            if c.len() >= 2 {
                Some((c[0].as_f64()?, c[1].as_f64()?))
            } else {
                None
            }
        })
        .collect();

    if pts.len() > 1 && (pts[0].0 - pts.last().unwrap().0).abs() < 1e-6 && (pts[0].1 - pts.last().unwrap().1).abs() < 1e-6 {
        pts.pop();
    }
    pts
}

fn signed_shoelace_area(pts: &[(f64, f64)]) -> f64 {
    if pts.len() < 3 {
        return 0.0;
    }
    let mut sum = 0.0;
    for i in 0..pts.len() {
        let (x1, y1) = pts[i];
        let (x2, y2) = pts[(i + 1) % pts.len()];
        sum += x1 * y2 - x2 * y1;
    }
    0.5 * sum
}

fn ensure_ccw_f32(pts_f64: &[(f64, f64)]) -> Vec<(f32, f32)> {
    if pts_f64.is_empty() {
        return Vec::new();
    }
    let signed = signed_shoelace_area(pts_f64);
    if signed < 0.0 {
        pts_f64
            .iter()
            .rev()
            .map(|&(x, y)| (x as f32, y as f32))
            .collect()
    } else {
        pts_f64.iter().map(|&(x, y)| (x as f32, y as f32)).collect()
    }
}

/// Returns true if >= 96% of the polygon's perimeter consists of horizontal or vertical edges.
/// Kept strict for pure-rectilinear fast-path routing.
pub fn is_orthogonal_rectilinear(pts: &[(f64, f64)]) -> bool {
    if pts.len() < 3 {
        return false;
    }
    let mut total_len = 0.0_f64;
    let mut ortho_len = 0.0_f64;
    for i in 0..pts.len() {
        let (x1, y1) = pts[i];
        let (x2, y2) = pts[(i + 1) % pts.len()];
        let dx = (x2 - x1).abs();
        let dy = (y2 - y1).abs();
        let seg_len = dx.hypot(dy);
        if seg_len <= 1e-6 {
            continue;
        }
        total_len += seg_len;
        if dx <= 0.015 * seg_len || dy <= 0.015 * seg_len {
            ortho_len += seg_len;
        }
    }
    total_len > 0.0 && (ortho_len / total_len) >= 0.96
}

/// Returns true if the polygon is a quasi-orthogonal rectangular/plate body
/// (e.g. rectangular plates with corner chamfers or fillets):
/// - axis-aligned perimeter ratio >= 0.78, AND
/// - bounding-box fill (`rectangularity = |area| / (bw * bh)`) >= 0.78.
///
/// Triangles, V-chevrons, curved lugs, and deep concave L-brackets (`rectangularity < 0.78`)
/// intentionally return `false` so `"auto"` mode preserves fine `15°` rotation for them.
pub fn is_quasi_orthogonal(pts: &[(f64, f64)]) -> bool {
    if pts.len() < 3 {
        return false;
    }
    let mut total_len = 0.0_f64;
    let mut ortho_len = 0.0_f64;
    let mut x_min = f64::INFINITY;
    let mut y_min = f64::INFINITY;
    let mut x_max = f64::NEG_INFINITY;
    let mut y_max = f64::NEG_INFINITY;

    for i in 0..pts.len() {
        let (x1, y1) = pts[i];
        let (x2, y2) = pts[(i + 1) % pts.len()];
        x_min = x_min.min(x1);
        y_min = y_min.min(y1);
        x_max = x_max.max(x1);
        y_max = y_max.max(y1);
        let dx = (x2 - x1).abs();
        let dy = (y2 - y1).abs();
        let seg_len = dx.hypot(dy);
        if seg_len <= 1e-6 {
            continue;
        }
        total_len += seg_len;
        if dx <= 0.015 * seg_len || dy <= 0.015 * seg_len {
            ortho_len += seg_len;
        }
    }

    let bw = x_max - x_min;
    let bh = y_max - y_min;
    if total_len <= 0.0 || bw <= 1e-6 || bh <= 1e-6 {
        return false;
    }

    let ortho_ratio = ortho_len / total_len;
    let area = signed_shoelace_area(pts).abs();
    let rectangularity = area / (bw * bh);
    ortho_ratio >= 0.78 && rectangularity >= 0.78
}

fn build_orientation_from_mode(mode: &str, outer_pts: &[(f64, f64)]) -> Value {
    let rotation = match mode {
        "auto" => {
            if is_quasi_orthogonal(outer_pts) {
                json!({ "mode": "stepped", "step": 90.0 })
            } else {
                json!({ "mode": "stepped", "step": 15.0 })
            }
        }
        "continuous" | "free" => json!({ "mode": "continuous" }),
        "fine_15deg" | "stepped_15" => json!({ "mode": "stepped", "step": 15.0 }),
        "stepped_30" => json!({ "mode": "stepped", "step": 30.0 }),
        "orthogonal" | "stepped_90" => json!({ "mode": "stepped", "step": 90.0 }),
        "grain_locked" | "grain" => json!({ "mode": "discrete", "angles": [0.0, 180.0] }),
        "none" | "fixed" => json!({ "mode": "discrete", "angles": [0.0] }),
        _ => json!({ "mode": "stepped", "step": 15.0 }),
    };
    json!({ "rotation": rotation })
}

fn legacy_angles_to_orientation(angles_val: Option<&Value>) -> Value {
    if let Some(arr) = angles_val.and_then(|v| v.as_array()) {
        let angles: Vec<f64> = arr.iter().filter_map(|x| x.as_f64()).collect();
        if !angles.is_empty() {
            return json!({
                "rotation": {
                    "mode": "discrete",
                    "angles": angles
                }
            });
        }
    }
    json!({
        "rotation": {
            "mode": "stepped",
            "step": 90.0
        }
    })
}

pub fn normalize_sparrow_json_v2(
    raw_json: &str,
    part_spacing_override: Option<f64>,
    sheet_margin: Option<f64>,
    rotation_mode_override: Option<&str>,
) -> Result<NormalizedInput> {
    let mut root: Value =
        serde_json::from_str(raw_json).context("Invalid JSON input for nesting")?;
    let root_obj = root
        .as_object_mut()
        .context("Nesting JSON root must be an object")?;

    let original_strip_height = root_obj
        .get("strip_height")
        .and_then(|v| v.as_f64())
        .unwrap_or(6000.0);

    let existing_sep = root_obj.get("min_item_separation").and_then(|v| v.as_f64());
    let effective_separation = part_spacing_override
        .or(existing_sep)
        .unwrap_or(1.0)
        .max(0.0);
    root_obj.insert(
        "min_item_separation".to_string(),
        json!(effective_separation),
    );

    let requested_margin = sheet_margin.unwrap_or(0.0).max(0.0);
    let extra_margin = (requested_margin - 0.5 * effective_separation).max(0.0);
    let (usable_strip_height, y_margin_offset) = if extra_margin > 0.0
        && (original_strip_height - 2.0 * extra_margin) > (effective_separation + 20.0)
    {
        (original_strip_height - 2.0 * extra_margin, extra_margin)
    } else {
        (original_strip_height, 0.0)
    };
    root_obj.insert("strip_height".to_string(), json!(usable_strip_height));

    let mut hole_areas_by_id: HashMap<u64, f64> = HashMap::new();
    let mut holes_by_id: HashMap<u64, Vec<Vec<(f32, f32)>>> = HashMap::new();
    let mut outer_by_id: HashMap<u64, Vec<(f32, f32)>> = HashMap::new();
    let mut demands_by_id: HashMap<u64, usize> = HashMap::new();

    if let Some(items) = root_obj.get_mut("items").and_then(|v| v.as_array_mut()) {
        for item in items.iter_mut() {
            let Some(item_obj): Option<&mut Map<String, Value>> = item.as_object_mut() else {
                continue;
            };

            let item_id = item_obj.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
            let demand = item_obj.get("demand").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            demands_by_id.insert(item_id, demand);

            // Extract outer and holes first so `"auto"` rotation can inspect outer geometry
            let mut outer_pts_f64: Vec<(f64, f64)> = Vec::new();

            if let Some(shape_obj) = item_obj.get_mut("shape").and_then(|s| s.as_object_mut()) {
                let shape_type = shape_obj
                    .get("type")
                    .and_then(|t| t.as_str())
                    .unwrap_or("simple_polygon")
                    .to_string();

                if shape_type == "polygon" {
                    if let Some(data_obj) = shape_obj.get("data").and_then(|d| d.as_object()) {
                        let outer_val = data_obj.get("outer").cloned().unwrap_or_else(|| json!([]));
                        outer_pts_f64 = extract_ring_f64(&outer_val);
                        outer_by_id.insert(item_id, ensure_ccw_f32(&outer_pts_f64));

                        let mut hole_sum = 0.0_f64;
                        let mut item_holes_ccw = Vec::new();
                        if let Some(holes_arr) = data_obj.get("inner").and_then(|inn| inn.as_array())
                        {
                            for h_val in holes_arr {
                                let h_pts = extract_ring_f64(h_val);
                                let h_area = signed_shoelace_area(&h_pts).abs();
                                if h_pts.len() >= 3 && h_area > 1e-3 {
                                    hole_sum += h_area;
                                    item_holes_ccw.push(ensure_ccw_f32(&h_pts));
                                }
                            }
                        }

                        if hole_sum > 0.0 {
                            hole_areas_by_id.insert(item_id, hole_sum);
                        }
                        if !item_holes_ccw.is_empty() {
                            holes_by_id.insert(item_id, item_holes_ccw);
                        }

                        shape_obj.insert("type".to_string(), json!("simple_polygon"));
                        shape_obj.insert("data".to_string(), outer_val);
                    }
                } else if let Some(data_val) = shape_obj.get("data") {
                    outer_pts_f64 = extract_ring_f64(data_val);
                    outer_by_id.insert(item_id, ensure_ccw_f32(&outer_pts_f64));
                }
            }

            // Convert orientation to jagua-rs v2.0 schema and strip legacy keys
            let legacy_orient = item_obj
                .remove("allowed_orientations")
                .or_else(|| item_obj.remove("allowed_rotations"));
            item_obj.remove("allowed_reflection_axes");

            if let Some(mode_str) = rotation_mode_override {
                item_obj.insert(
                    "orientation".to_string(),
                    build_orientation_from_mode(mode_str, &outer_pts_f64),
                );
            } else if !item_obj.contains_key("orientation") {
                item_obj.insert(
                    "orientation".to_string(),
                    legacy_angles_to_orientation(legacy_orient.as_ref()),
                );
            }
        }
    }

    let json_v2 = serde_json::to_string(&root).context("Failed to serialize v2 nesting JSON")?;

    Ok(NormalizedInput {
        json_v2,
        hole_areas_by_id,
        holes_by_id,
        outer_by_id,
        demands_by_id,
        original_strip_height,
        usable_strip_height,
        y_margin_offset,
        x_margin_offset: extra_margin,
        effective_separation,
    })
}

/// Rebuild a normalized `json_v2` keeping only items with `remaining_demands[id] > 0`.
pub fn rebuild_json_v2_with_demands(
    base_json_v2: &str,
    remaining_demands: &HashMap<u64, usize>,
) -> Result<String> {
    rebuild_json_v2_with_demands_and_height(base_json_v2, remaining_demands, None)
}

/// Rebuild a normalized `json_v2` keeping only items with `remaining_demands[id] > 0`,
/// optionally overriding `strip_height` for heterogeneous sheet sizes (Phase 5).
pub fn rebuild_json_v2_with_demands_and_height(
    base_json_v2: &str,
    remaining_demands: &HashMap<u64, usize>,
    new_usable_height: Option<f64>,
) -> Result<String> {
    let mut root: Value = serde_json::from_str(base_json_v2)?;
    if let Some(h) = new_usable_height {
        if let Some(obj) = root.as_object_mut() {
            obj.insert("strip_height".to_string(), json!(h));
        }
    }
    if let Some(items) = root.get_mut("items").and_then(|v| v.as_array_mut()) {
        items.retain_mut(|item| {
            let id = item.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
            let qty = remaining_demands.get(&id).copied().unwrap_or(0);
            if qty > 0 {
                if let Some(obj) = item.as_object_mut() {
                    obj.insert("demand".to_string(), json!(qty));
                }
                true
            } else {
                false
            }
        });
    }
    Ok(serde_json::to_string(&root)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_legacy_polygon_with_holes_and_extracts_ccw_rings() {
        let legacy = r#"{
            "name": "flange_test",
            "strip_height": 1000.0,
            "items": [{
                "id": 7,
                "demand": 3,
                "allowed_orientations": [0.0, 90.0, 180.0, 270.0],
                "shape": {
                    "type": "polygon",
                    "data": {
                        "outer": [[0.0, 0.0], [100.0, 0.0], [100.0, 100.0], [0.0, 100.0]],
                        "inner": [[[20.0, 20.0], [20.0, 80.0], [80.0, 80.0], [80.0, 20.0]]]
                    }
                }
            }]
        }"#;

        let norm = normalize_sparrow_json_v2(legacy, Some(4.0), Some(10.0), Some("auto"))
            .expect("normalization should succeed");

        assert!((norm.hole_areas_by_id[&7] - 3600.0).abs() < 1e-6);
        assert_eq!(norm.holes_by_id[&7].len(), 1);
        assert!((norm.y_margin_offset - 8.0).abs() < 1e-6);

        let parsed: Value = serde_json::from_str(&norm.json_v2).unwrap();
        // Square outer is 100% orthogonal -> "auto" selects step: 90.0!
        assert_eq!(
            parsed["items"][0]["orientation"]["rotation"]["step"].as_f64(),
            Some(90.0)
        );
    }

    #[test]
    fn auto_rotation_distinguishes_orthogonal_vs_angled_shapes() {
        let rect = vec![(0.0, 0.0), (200.0, 0.0), (200.0, 100.0), (0.0, 100.0)];
        let triangle = vec![(0.0, 0.0), (140.0, 35.0), (45.0, 130.0)];
        assert!(is_orthogonal_rectilinear(&rect));
        assert!(!is_orthogonal_rectilinear(&triangle));
    }

    fn sample_arc_test(cx: f64, cy: f64, r: f64, start: f64, end: f64, segs: usize) -> Vec<(f64, f64)> {
        (0..=segs)
            .map(|i| {
                let a = start + (end - start) * (i as f64 / segs as f64);
                (cx + r * a.cos(), cy + r * a.sin())
            })
            .collect()
    }

    #[test]
    fn auto_rotation_classifies_quasi_orthogonal_plates_vs_concave_and_triangles() {
        // abc-006: 150x150 plate with two 20x20 corner chamfers
        let abc_006 = vec![
            (20.0, 0.0),
            (150.0, 0.0),
            (150.0, 150.0),
            (20.0, 150.0),
            (0.0, 130.0),
            (0.0, 20.0),
        ];
        // abc-008: 70x132 plate with two R=14 rounded corners
        let mut abc_008 = vec![(0.0, 0.0)];
        abc_008.extend(sample_arc_test(56.0, 14.0, 14.0, -std::f64::consts::FRAC_PI_2, 0.0, 8));
        abc_008.extend(sample_arc_test(56.0, 118.0, 14.0, 0.0, std::f64::consts::FRAC_PI_2, 8));
        abc_008.push((0.0, 132.0));
        // abc-009: 34x132 plate with two 8x8 corner chamfers
        let abc_009 = vec![
            (8.0, 0.0),
            (34.0, 0.0),
            (34.0, 132.0),
            (8.0, 132.0),
            (0.0, 124.0),
            (0.0, 8.0),
        ];
        // abc-011: 100x60 right triangle
        let abc_011 = vec![(0.0, 0.0), (100.0, 0.0), (0.0, 60.0)];
        // ruot_ga_coi_141: 357.19x229.98 V-chevron
        let (w, h, r) = (357.19_f64, 229.98_f64, 9.26_f64);
        let (ax, ay) = (r, h * 0.5);
        let (bx, by_top, by_bot) = (w - r, h - r, r);
        let alpha = (by_top - ay).atan2(bx - ax);
        let x_inner = ax + r / alpha.sin();
        let mut ruot_ga_coi_141 = Vec::new();
        ruot_ga_coi_141.extend(sample_arc_test(
            ax,
            ay,
            r,
            std::f64::consts::FRAC_PI_2 + alpha,
            1.5 * std::f64::consts::PI - alpha,
            10,
        ));
        ruot_ga_coi_141.extend(sample_arc_test(
            bx,
            by_bot,
            r,
            -std::f64::consts::FRAC_PI_2 - alpha,
            std::f64::consts::FRAC_PI_2 - alpha,
            12,
        ));
        ruot_ga_coi_141.push((x_inner, ay));
        ruot_ga_coi_141.extend(sample_arc_test(
            bx,
            by_top,
            r,
            -std::f64::consts::FRAC_PI_2 + alpha,
            std::f64::consts::FRAC_PI_2 + alpha,
            12,
        ));
        // Deep concave L-bracket (100% ortho perimeter, rectangularity ~0.495 < 0.78)
        let deep_l_bracket = vec![
            (0.0, 0.0),
            (320.0, 0.0),
            (320.0, 75.0),
            (85.0, 75.0),
            (85.0, 240.0),
            (0.0, 240.0),
        ];

        // Pure rectilinear >= 0.96 check stays strict (chamfered/filleted plates are NOT pure rects)
        assert!(!is_orthogonal_rectilinear(&abc_006));
        assert!(!is_orthogonal_rectilinear(&abc_008));
        assert!(!is_orthogonal_rectilinear(&abc_009));

        // Quasi-orthogonal classifies abc-006, abc-008, abc-009 -> 90° in auto mode
        assert!(is_quasi_orthogonal(&abc_006));
        assert!(is_quasi_orthogonal(&abc_008));
        assert!(is_quasi_orthogonal(&abc_009));
        // Triangle, V-chevron, and deep L-bracket stay 15° in auto mode
        assert!(!is_quasi_orthogonal(&abc_011));
        assert!(!is_quasi_orthogonal(&ruot_ga_coi_141));
        assert!(!is_quasi_orthogonal(&deep_l_bracket));

        let to_ring = |pts: &[(f64, f64)]| -> Value {
            json!(pts.iter().map(|(x, y)| json!([x, y])).collect::<Vec<_>>())
        };
        let raw = json!({
            "name": "auto_rotation_classification",
            "strip_height": 1510.0,
            "items": [
                { "id": 6, "demand": 1, "shape": { "type": "simple_polygon", "data": to_ring(&abc_006) } },
                { "id": 8, "demand": 1, "shape": { "type": "simple_polygon", "data": to_ring(&abc_008) } },
                { "id": 9, "demand": 1, "shape": { "type": "simple_polygon", "data": to_ring(&abc_009) } },
                { "id": 11, "demand": 1, "shape": { "type": "simple_polygon", "data": to_ring(&abc_011) } },
                { "id": 141, "demand": 1, "shape": { "type": "simple_polygon", "data": to_ring(&ruot_ga_coi_141) } },
                { "id": 200, "demand": 1, "shape": { "type": "simple_polygon", "data": to_ring(&deep_l_bracket) } }
            ]
        })
        .to_string();

        let norm = normalize_sparrow_json_v2(&raw, Some(2.0), None, Some("auto")).unwrap();
        let parsed: Value = serde_json::from_str(&norm.json_v2).unwrap();
        let steps: Vec<f64> = parsed["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|it| it["orientation"]["rotation"]["step"].as_f64().unwrap())
            .collect();
        assert_eq!(steps, vec![90.0, 90.0, 90.0, 15.0, 15.0, 15.0]);
    }
}
