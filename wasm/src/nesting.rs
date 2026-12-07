//! Nesting engine module for WASM (`sparrow` v0.3 + `jagua-rs` v2.0 + Hybrid Rectilinear & Pair Clustering)
//!
//! Synchronized with Desktop `src-tauri/src/nesting_engine/`:
//! - Smart `"auto"` per-item rotation (`is_quasi_orthogonal`: `>= 78%` ortho perimeter AND
//!   `>= 78%` rectangularity -> `90°`, while triangles / V-chevrons / deep L-brackets stay `15°`;
//!   strict `>= 96%` rectilinear check retained for pure-rect fast-path)
//! - Two-Stage Part-in-Hole pre-nesting (`ShapeModifyMode::Deflate`)
//! - Collision-free Pairwise Polygon Clustering (`pair_cluster`, `reflected == false`)
//! - Full 5-rule MaxRects + `ContactPoint` + `shared_cut_length_mm` Hybrid Rectilinear Packer (`rect_packer`)
//! - Monotonic Best-of-Solvers selection via `is_better_nesting_output`

use crate::lattice_packer;
use crate::pair_cluster;
use crate::rect_packer;
use jagua_rs::collision_detection::hazards::filter::NoFilter;
use jagua_rs::entities::{Container, Item, Layout};
use jagua_rs::geometry::geo_enums::RotationRange;
use jagua_rs::geometry::geo_traits::Transformable;
use jagua_rs::geometry::shape_modification::{ShapeModifyConfig, ShapeModifyMode};
use jagua_rs::geometry::{DTransformation, OriginalShape, Transformation};
use jagua_rs::io::export::export_layout_snapshot;
use jagua_rs::io::ext_repr::ExtSPolygon;
use jagua_rs::io::import::{import_simple_polygon, Importer};
use jagua_rs::probs::spp::entities::SPSolution;
use jagua_rs::probs::spp::io::ext_repr::ExtSPInstance;
use jagua_rs::probs::spp::io::import_instance;
use jagua_rs::Instant;
use rand::rngs::Xoshiro256PlusPlus;
use rand::SeedableRng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sparrow::config::*;
use sparrow::consts::{DEFAULT_FAIL_DECAY_RATIO_CMPR, DEFAULT_MAX_CONSEQ_FAILS_EXPL};
use sparrow::optimizer::optimize;
use sparrow::util::listener::{ReportType, SolutionListener};
use sparrow::util::terminator::Terminator;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use wasm_bindgen::prelude::*;

const EXPLORE_TIME_RATIO: f32 = 0.70;
const COMPRESS_TIME_RATIO: f32 = 0.30;
pub(crate) const MIN_USABLE_REMNANT_MM: f64 = 300.0;
const MIN_DEFLATED_HOLE_AREA_MM2: f32 = 900.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OptimizationMode {
    Quick,
    Production,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SheetSpec {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub quantity: Option<usize>,
    #[serde(default)]
    pub is_remnant: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MultiBinConfig {
    pub max_sheet_width: f64,
    pub max_sheet_height: f64,
    #[serde(default)]
    pub sheets: Option<Vec<SheetSpec>>,
    #[serde(default)]
    pub allow_standard_fallback: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NestingConfig {
    pub time_limit: Option<u64>,
    pub seed: Option<u64>,
    pub use_early_termination: bool,
    pub n_workers: usize,
    pub mode: Option<OptimizationMode>,
    pub multi_bin: Option<MultiBinConfig>,
    #[serde(default)]
    pub part_spacing: Option<f64>,
    #[serde(default)]
    pub sheet_margin: Option<f64>,
    #[serde(default)]
    pub rotation_mode: Option<String>,
    #[serde(default)]
    pub enable_part_in_hole: Option<bool>,
    #[serde(default)]
    pub enable_hybrid_rect: Option<bool>,
    #[serde(default)]
    pub enable_pre_pairing: Option<bool>,
    /// Opt-in Phase 3 Selective Zero-Gap Common-Line Cutting (default: false)
    #[serde(default)]
    pub enable_common_line: Option<bool>,
    /// Optional kerf gap (mm) between adjacent common-line edges when enabled (default: 0.0)
    #[serde(default)]
    pub common_line_kerf_mm: Option<f64>,
}

impl Default for NestingConfig {
    fn default() -> Self {
        Self {
            time_limit: Some(60),
            seed: None,
            use_early_termination: true,
            n_workers: 1,
            mode: None,
            multi_bin: None,
            part_spacing: None,
            sheet_margin: None,
            rotation_mode: None,
            enable_part_in_hole: Some(true),
            enable_hybrid_rect: Some(true),
            enable_pre_pairing: Some(true),
            enable_common_line: Some(false),
            common_line_kerf_mm: Some(0.0),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NestingResult {
    pub svg: String,
    pub utilization: f64,
    pub strip_width: f64,
    pub strip_height: f64,
    pub placements: Vec<Placement>,
    pub computation_time_secs: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub multi_bin_result: Option<MultiBinResult>,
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
pub struct Placement {
    pub item_id: usize,
    pub x: f64,
    pub y: f64,
    pub rotation: f64,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub reflected: bool,
    #[serde(default)]
    pub ext_transform: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nested_in_hole_of: Option<usize>,
    #[serde(default)]
    pub bbox_x_min: f64,
    #[serde(default)]
    pub bbox_width: f64,
    #[serde(default)]
    pub net_area: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MultiBinResult {
    pub bins: Vec<BinResult>,
    pub total_sheets: usize,
    pub overall_utilization: f64,
    pub unplaced_item_ids: Vec<usize>,
    pub effective_sheets: f64,
    pub usable_remnant_width: f64,
    #[serde(default)]
    pub usable_remnant_height: f64,
    #[serde(default)]
    pub remnant_sheets_used: usize,
    #[serde(default)]
    pub remnant_area_mm2: f64,
    #[serde(default)]
    pub standard_area_mm2: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BinResult {
    pub bin_index: usize,
    pub width_used: f64,
    pub height: f64,
    pub max_width: f64,
    pub placed_items: Vec<BinPlacement>,
    pub utilization: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub svg_string: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sheet_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sheet_label: Option<String>,
    #[serde(default)]
    pub is_remnant: bool,
    #[serde(default)]
    pub usable_remnant_width: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BinPlacement {
    pub item_id: usize,
    pub x: f64,
    pub y: f64,
    pub rotation: f64,
    pub original_strip_x: f64,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub reflected: bool,
    #[serde(default)]
    pub ext_transform: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nested_in_hole_of: Option<usize>,
}

#[derive(Clone)]
pub(crate) struct HoleChild {
    pub(crate) host_id: u64,
    pub(crate) host_copy_idx: usize,
    pub(crate) child_id: u64,
    pub(crate) local_ext_dt: DTransformation,
    pub(crate) child_net_area: f64,
}

pub struct WasmTerminator {
    deadline: Option<Instant>,
}

impl WasmTerminator {
    pub fn new() -> Self {
        Self { deadline: None }
    }
}

impl Terminator for WasmTerminator {
    fn kill(&self) -> bool {
        self.deadline.is_some_and(|d| Instant::now() > d)
    }

    fn new_timeout(&mut self, duration: Duration) {
        self.deadline = Some(Instant::now() + duration);
    }

    fn timeout_at(&self) -> Option<Instant> {
        self.deadline
    }
}

pub struct WasmSolutionListener;

impl SolutionListener for WasmSolutionListener {
    fn report(&mut self, _report_type: ReportType, solution: &SPSolution) {
        #[cfg(target_arch = "wasm32")]
        web_sys::console::log_1(
            &format!("Solution update: strip_width={:.2}", solution.strip_width()).into(),
        );
        #[cfg(not(target_arch = "wasm32"))]
        let _ = solution;
    }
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
    if pts.len() > 1
        && (pts[0].0 - pts.last().unwrap().0).abs() < 1e-6
        && (pts[0].1 - pts.last().unwrap().1).abs() < 1e-6
    {
        pts.pop();
    }
    pts
}

fn signed_area(pts: &[(f64, f64)]) -> f64 {
    if pts.len() < 3 {
        return 0.0;
    }
    let mut s = 0.0;
    for i in 0..pts.len() {
        let (x1, y1) = pts[i];
        let (x2, y2) = pts[(i + 1) % pts.len()];
        s += x1 * y2 - x2 * y1;
    }
    0.5 * s
}

fn ensure_ccw_f32(pts: &[(f64, f64)]) -> Vec<(f32, f32)> {
    if signed_area(pts) < 0.0 {
        pts.iter().rev().map(|&(x, y)| (x as f32, y as f32)).collect()
    } else {
        pts.iter().map(|&(x, y)| (x as f32, y as f32)).collect()
    }
}

/// Returns true if >= 96% of the polygon's perimeter consists of horizontal or vertical edges.
/// Kept strict for pure-rectilinear fast-path routing.
pub fn is_orthogonal_rectilinear(pts: &[(f64, f64)]) -> bool {
    if pts.len() < 3 {
        return false;
    }
    let (mut tot, mut ortho) = (0.0_f64, 0.0_f64);
    for i in 0..pts.len() {
        let dx = (pts[(i + 1) % pts.len()].0 - pts[i].0).abs();
        let dy = (pts[(i + 1) % pts.len()].1 - pts[i].1).abs();
        let len = dx.hypot(dy);
        if len > 1e-6 {
            tot += len;
            if dx <= 0.015 * len || dy <= 0.015 * len {
                ortho += len;
            }
        }
    }
    tot > 0.0 && (ortho / tot) >= 0.96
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
    let (mut tot, mut ortho) = (0.0_f64, 0.0_f64);
    let (mut x_min, mut y_min) = (f64::INFINITY, f64::INFINITY);
    let (mut x_max, mut y_max) = (f64::NEG_INFINITY, f64::NEG_INFINITY);

    for i in 0..pts.len() {
        let (x1, y1) = pts[i];
        let (x2, y2) = pts[(i + 1) % pts.len()];
        x_min = x_min.min(x1);
        y_min = y_min.min(y1);
        x_max = x_max.max(x1);
        y_max = y_max.max(y1);
        let dx = (x2 - x1).abs();
        let dy = (y2 - y1).abs();
        let len = dx.hypot(dy);
        if len > 1e-6 {
            tot += len;
            if dx <= 0.015 * len || dy <= 0.015 * len {
                ortho += len;
            }
        }
    }

    let bw = x_max - x_min;
    let bh = y_max - y_min;
    if tot <= 0.0 || bw <= 1e-6 || bh <= 1e-6 {
        return false;
    }

    let ortho_ratio = ortho / tot;
    let rectangularity = signed_area(pts).abs() / (bw * bh);
    ortho_ratio >= 0.78 && rectangularity >= 0.78
}

pub(crate) struct WasmNorm {
    pub(crate) json_v2: String,
    pub(crate) hole_areas: HashMap<u64, f64>,
    pub(crate) holes_by_id: HashMap<u64, Vec<Vec<(f32, f32)>>>,
    pub(crate) outer_by_id: HashMap<u64, Vec<(f32, f32)>>,
    pub(crate) demands_by_id: HashMap<u64, usize>,
    pub(crate) orig_h: f64,
    pub(crate) y_off: f64,
    pub(crate) x_off: f64,
    pub(crate) sep: f64,
}

pub(crate) fn normalize_wasm_json(
    raw_json: &str,
    part_spacing: Option<f64>,
    sheet_margin: Option<f64>,
    rotation_mode: Option<&str>,
) -> Result<WasmNorm, String> {
    let mut root: Value =
        serde_json::from_str(raw_json).map_err(|e| format!("Invalid JSON: {}", e))?;
    let obj = root.as_object_mut().ok_or("JSON root must be object")?;

    let orig_h = obj
        .get("strip_height")
        .and_then(|v| v.as_f64())
        .unwrap_or(6000.0);
    let sep = part_spacing
        .or_else(|| obj.get("min_item_separation").and_then(|v| v.as_f64()))
        .unwrap_or(1.0)
        .max(0.0);
    obj.insert("min_item_separation".to_string(), json!(sep));

    let extra_margin = (sheet_margin.unwrap_or(0.0).max(0.0) - 0.5 * sep).max(0.0);
    let (usable_h, y_off) = if extra_margin > 0.0 && (orig_h - 2.0 * extra_margin) > (sep + 20.0) {
        (orig_h - 2.0 * extra_margin, extra_margin)
    } else {
        (orig_h, 0.0)
    };
    obj.insert("strip_height".to_string(), json!(usable_h));

    let mut hole_areas = HashMap::new();
    let mut holes_by_id = HashMap::new();
    let mut outer_by_id = HashMap::new();
    let mut demands_by_id = HashMap::new();

    if let Some(items) = obj.get_mut("items").and_then(|v| v.as_array_mut()) {
        for item in items.iter_mut() {
            let Some(item_obj) = item.as_object_mut() else {
                continue;
            };
            let id = item_obj.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
            let demand = item_obj.get("demand").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            demands_by_id.insert(id, demand);

            let mut outer_pts = Vec::new();
            if let Some(shape_obj) = item_obj.get_mut("shape").and_then(|s| s.as_object_mut()) {
                if shape_obj.get("type").and_then(|t| t.as_str()) == Some("polygon") {
                    if let Some(data_obj) = shape_obj.get("data").and_then(|d| d.as_object()) {
                        let outer = data_obj.get("outer").cloned().unwrap_or_else(|| json!([]));
                        outer_pts = extract_ring_f64(&outer);
                        outer_by_id.insert(id, ensure_ccw_f32(&outer_pts));
                        let mut h_sum = 0.0;
                        let mut h_rings = Vec::new();
                        if let Some(arr) = data_obj.get("inner").and_then(|i| i.as_array()) {
                            for hv in arr {
                                let hp = extract_ring_f64(hv);
                                let ha = signed_area(&hp).abs();
                                if hp.len() >= 3 && ha > 1e-3 {
                                    h_sum += ha;
                                    h_rings.push(ensure_ccw_f32(&hp));
                                }
                            }
                        }
                        if h_sum > 0.0 {
                            hole_areas.insert(id, h_sum);
                        }
                        if !h_rings.is_empty() {
                            holes_by_id.insert(id, h_rings);
                        }
                        shape_obj.insert("type".to_string(), json!("simple_polygon"));
                        shape_obj.insert("data".to_string(), outer);
                    }
                } else if let Some(dv) = shape_obj.get("data") {
                    outer_pts = extract_ring_f64(dv);
                    outer_by_id.insert(id, ensure_ccw_f32(&outer_pts));
                }
            }

            let legacy = item_obj
                .remove("allowed_orientations")
                .or_else(|| item_obj.remove("allowed_rotations"));
            item_obj.remove("allowed_reflection_axes");

            if let Some(m) = rotation_mode {
                let rot = match m {
                    "auto" => {
                        if is_quasi_orthogonal(&outer_pts) {
                            json!({ "mode": "stepped", "step": 90.0 })
                        } else {
                            json!({ "mode": "stepped", "step": 15.0 })
                        }
                    }
                    "continuous" | "free" => json!({ "mode": "continuous" }),
                    "fine_15deg" | "stepped_15" => json!({ "mode": "stepped", "step": 15.0 }),
                    "stepped_30" => json!({ "mode": "stepped", "step": 30.0 }),
                    "orthogonal" | "stepped_90" => json!({ "mode": "stepped", "step": 90.0 }),
                    "grain_locked" | "grain" => {
                        json!({ "mode": "discrete", "angles": [0.0, 180.0] })
                    }
                    "none" | "fixed" => json!({ "mode": "discrete", "angles": [0.0] }),
                    _ => json!({ "mode": "stepped", "step": 15.0 }),
                };
                item_obj.insert("orientation".to_string(), json!({ "rotation": rot }));
            } else if !item_obj.contains_key("orientation") {
                let angles: Vec<f64> = legacy
                    .and_then(|v| v.as_array().cloned())
                    .map(|a| a.iter().filter_map(|x| x.as_f64()).collect())
                    .unwrap_or_default();
                let orient = if angles.is_empty() {
                    json!({ "rotation": { "mode": "stepped", "step": 90.0 } })
                } else {
                    json!({ "rotation": { "mode": "discrete", "angles": angles } })
                };
                item_obj.insert("orientation".to_string(), orient);
            }
        }
    }

    let json_v2 = serde_json::to_string(&root).map_err(|e| e.to_string())?;
    Ok(WasmNorm {
        json_v2,
        hole_areas,
        holes_by_id,
        outer_by_id,
        demands_by_id,
        orig_h,
        y_off,
        x_off: extra_margin,
        sep,
    })
}

pub(crate) fn compose_child_world_transform(
    local_ext_dtransf: &DTransformation,
    host_sheet_dtransf: &DTransformation,
) -> DTransformation {
    Transformation::empty()
        .transform_from_decomposed(local_ext_dtransf)
        .transform_from_decomposed(host_sheet_dtransf)
        .decompose()
}

pub(crate) fn transform_ring_and_bbox(
    ring: &[(f32, f32)],
    dt: &DTransformation,
) -> (Vec<(f64, f64)>, f64, f64, f64, f64) {
    if ring.is_empty() {
        return (Vec::new(), 0.0, 0.0, 0.0, 0.0);
    }
    let rot = dt.rotation() as f64;
    let (c, s) = (rot.cos(), rot.sin());
    let (tx, ty) = dt.translation();
    let (tx, ty) = (tx as f64, ty as f64);
    let mut x_min = f64::INFINITY;
    let mut y_min = f64::INFINITY;
    let mut x_max = f64::NEG_INFINITY;
    let mut y_max = f64::NEG_INFINITY;
    let mut pts = Vec::with_capacity(ring.len());
    for &(px, py) in ring {
        let x0 = px as f64;
        let y0 = if dt.reflected { -(py as f64) } else { py as f64 };
        let wx = x0 * c - y0 * s + tx;
        let wy = x0 * s + y0 * c + ty;
        x_min = x_min.min(wx);
        y_min = y_min.min(wy);
        x_max = x_max.max(wx);
        y_max = y_max.max(wy);
        pts.push((wx, wy));
    }
    (
        pts,
        x_min,
        y_min,
        (x_max - x_min).max(0.0),
        (y_max - y_min).max(0.0),
    )
}

fn find_hole_pose(layout: &Layout, item: &Arc<Item>) -> Option<DTransformation> {
    let hb = layout.container().outer_cd().bbox();
    let angles: Vec<f32> = match item.allowed_orientations().rotations() {
        RotationRange::None => vec![0.0],
        RotationRange::Discrete(l) => l.iter().step_by((l.len() / 24).max(1)).copied().collect(),
        RotationRange::Continuous => (0..24)
            .map(|k| (k as f32) * std::f32::consts::TAU / 24.0)
            .collect(),
    };
    let mut best_score = f32::INFINITY;
    let mut best: Option<(f32, f32, f32)> = None;
    for &rot in &angles {
        let rs = item
            .shape_cd()
            .transform_clone(&Transformation::from_rotation(rot));
        let rb = rs.bbox();
        if rb.width() > hb.width() || rb.height() > hb.height() {
            continue;
        }
        let (tx_min, tx_max) = (hb.x_min - rb.x_min, hb.x_max - rb.x_max);
        let (ty_min, ty_max) = (hb.y_min - rb.y_min, hb.y_max - rb.y_max);
        for gx in 0..=15 {
            let tx = tx_min + (gx as f32 / 15.0) * (tx_max - tx_min);
            if (tx + rb.x_min) + 0.25 * (ty_min + rb.y_min) >= best_score {
                continue;
            }
            for gy in 0..=15 {
                let ty = ty_min + (gy as f32 / 15.0) * (ty_max - ty_min);
                let sc = (tx + rb.x_min) + 0.25 * (ty + rb.y_min);
                if sc >= best_score {
                    continue;
                }
                let cand = rs.transform_clone(&Transformation::from_translation((tx, ty)));
                if !layout.cde().detect_poly_collision(&cand, &NoFilter) {
                    best_score = sc;
                    best = Some((rot, tx, ty));
                    break;
                }
            }
        }
    }
    let (rot, mut tx, mut ty) = best?;
    let rs = item
        .shape_cd()
        .transform_clone(&Transformation::from_rotation(rot));
    for &st in &[4.0_f32, 1.0, 0.25] {
        loop {
            let mut moved = false;
            if !layout.cde().detect_poly_collision(
                &rs.transform_clone(&Transformation::from_translation((tx - st, ty))),
                &NoFilter,
            ) {
                tx -= st;
                moved = true;
            }
            if !layout.cde().detect_poly_collision(
                &rs.transform_clone(&Transformation::from_translation((tx, ty - st))),
                &NoFilter,
            ) {
                ty -= st;
                moved = true;
            }
            if !moved {
                break;
            }
        }
    }
    Some(DTransformation::new(rot, (tx, ty)))
}

fn pre_nest_wasm_holes(norm: &WasmNorm) -> Result<(Vec<HoleChild>, HashMap<u64, usize>), String> {
    let mut rem = norm.demands_by_id.clone();
    if norm.holes_by_id.is_empty() || rem.len() < 2 {
        return Ok((Vec::new(), rem));
    }
    let ext_sp: ExtSPInstance = serde_json::from_str(&norm.json_v2).map_err(|e| e.to_string())?;
    let scfg = DEFAULT_SPARROW_CONFIG;
    let imp = Importer::new(
        scfg.cde_config,
        scfg.poly_simpl_tolerance,
        scfg.narrow_concavity_cutoff_ratio,
    )
    .with_min_item_separation(norm.sep as f32)
    .map_err(|e| e.to_string())?;
    let mut items = Vec::new();
    for (i, ei) in ext_sp.items.iter().enumerate() {
        if ei.demand > 0 {
            items.push(imp.import_item(&ei.base, i).map_err(|e| e.to_string())?);
        }
    }
    let deflate = 0.5 * (norm.sep as f32) + (0.25 * (norm.sep as f32)).clamp(0.5, 2.5);
    let mut hosts: Vec<Arc<Item>> = items
        .iter()
        .filter(|it| norm.holes_by_id.contains_key(&it.external_id()))
        .cloned()
        .collect();
    hosts.sort_by(|a, b| b.area().total_cmp(&a.area()));

    let mut children_cand: Vec<(Arc<Item>, f64)> = items
        .iter()
        .map(|it| {
            let ha = norm.hole_areas.get(&it.external_id()).copied().unwrap_or(0.0);
            (it.clone(), (it.area() as f64 - ha).max(0.0))
        })
        .collect();
    children_cand.sort_by(|a, b| b.1.total_cmp(&a.1));

    let mut out = Vec::new();
    for h in &hosts {
        let hid = h.external_id();
        let hqty = rem.get(&hid).copied().unwrap_or(0);
        if hqty == 0 {
            continue;
        }
        let mut conts = Vec::new();
        if let Some(rings) = norm.holes_by_id.get(&hid) {
            for r in rings {
                if let Ok(sp) = import_simple_polygon(&ExtSPolygon(r.clone())) {
                    let orig = OriginalShape {
                        shape: sp,
                        pre_transform: DTransformation::empty(),
                        modify_mode: ShapeModifyMode::Deflate,
                        modify_config: ShapeModifyConfig {
                            offset: Some(deflate),
                            simplify_tolerance: None,
                            narrow_concavity_cutoff: None,
                        },
                    };
                    if let Ok(c) = Container::new(orig, vec![], scfg.cde_config) {
                        if c.outer_cd().area() >= MIN_DEFLATED_HOLE_AREA_MM2 {
                            conts.push(c);
                        }
                    }
                }
            }
        }
        for copy_idx in 0..hqty {
            for hc in &conts {
                let mut lay = Layout::new(hc.clone());
                let mut used = 0.0_f32;
                for (ci, _) in &children_cand {
                    let cid = ci.external_id();
                    if cid == hid || ci.area() >= h.area() {
                        continue;
                    }
                    while rem.get(&cid).copied().unwrap_or(0) > 0 {
                        if used + ci.shape_cd().area() > hc.outer_cd().area() * 0.96 {
                            break;
                        }
                        if let Some(dt) = find_hole_pose(&lay, ci) {
                            lay.place_item(ci, dt);
                            used += ci.shape_cd().area();
                            *rem.get_mut(&cid).unwrap() -= 1;
                        } else {
                            break;
                        }
                    }
                }
                if !lay.is_empty() {
                    for epi in export_layout_snapshot(&lay.save(), 0).placed_items {
                        let cid = epi.item_id;
                        let ha = norm.hole_areas.get(&cid).copied().unwrap_or(0.0);
                        let oa = items
                            .iter()
                            .find(|x| x.external_id() == cid)
                            .map(|x| x.area() as f64)
                            .unwrap_or(0.0);
                        out.push(HoleChild {
                            host_id: hid,
                            host_copy_idx: copy_idx,
                            child_id: cid,
                            local_ext_dt: DTransformation::from(epi.transformation),
                            child_net_area: (oa - ha).max(0.0),
                        });
                    }
                }
            }
        }
    }
    Ok((out, rem))
}

fn rebuild_demands_json(base: &str, rem: &HashMap<u64, usize>) -> Result<String, String> {
    rebuild_demands_and_height_json(base, rem, None)
}

pub(crate) fn rebuild_demands_and_height_json(
    base: &str,
    rem: &HashMap<u64, usize>,
    new_strip_height: Option<f64>,
) -> Result<String, String> {
    let mut root: Value = serde_json::from_str(base).map_err(|e| e.to_string())?;
    if let Some(h) = new_strip_height {
        if let Some(obj) = root.as_object_mut() {
            obj.insert("strip_height".to_string(), json!(h));
        }
    }
    if let Some(items) = root.get_mut("items").and_then(|v| v.as_array_mut()) {
        items.retain_mut(|it| {
            let id = it.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
            let q = rem.get(&id).copied().unwrap_or(0);
            if q > 0 {
                if let Some(o) = it.as_object_mut() {
                    o.insert("demand".to_string(), json!(q));
                }
                true
            } else {
                false
            }
        });
    }
    serde_json::to_string(&root).map_err(|e| e.to_string())
}

/// Lightweight single-sheet Sparrow probe used by `assorted_sheets` for irregular/curved polygons.
pub(crate) fn run_sparrow_probe(
    step_json: &str,
    config: &NestingConfig,
    probe_budget: Duration,
    hole_areas: &HashMap<u64, f64>,
    y_off: f64,
    x_off: f64,
) -> Result<Vec<Placement>, String> {
    let ext_sp_instance: ExtSPInstance = serde_json::from_str(step_json)
        .map_err(|e| format!("Not a valid v2 strip packing instance: {}", e))?;

    let mut sparrow_config = DEFAULT_SPARROW_CONFIG;
    let budget = probe_budget.max(Duration::from_millis(120));
    sparrow_config.expl_cfg.time_limit = budget.mul_f32(EXPLORE_TIME_RATIO);
    sparrow_config.cmpr_cfg.time_limit = budget.mul_f32(COMPRESS_TIME_RATIO);
    sparrow_config.expl_cfg.separator_config.n_workers = 1;
    sparrow_config.cmpr_cfg.separator_config.n_workers = 1;
    sparrow_config.expl_cfg.separator_config.strike_limit = 2;
    sparrow_config.expl_cfg.separator_config.iter_no_imprv_limit = 40;
    sparrow_config.cmpr_cfg.separator_config.strike_limit = 2;
    sparrow_config.cmpr_cfg.separator_config.iter_no_imprv_limit = 20;
    sparrow_config.expl_cfg.max_conseq_failed_attempts = Some(DEFAULT_MAX_CONSEQ_FAILS_EXPL);
    sparrow_config.cmpr_cfg.shrink_decay =
        ShrinkDecayStrategy::FailureBased(DEFAULT_FAIL_DECAY_RATIO_CMPR);

    let rng = match config.seed {
        Some(seed) => Xoshiro256PlusPlus::seed_from_u64(seed),
        None => Xoshiro256PlusPlus::seed_from_u64(rand::random()),
    };

    let importer = Importer::new(
        sparrow_config.cde_config,
        sparrow_config.poly_simpl_tolerance,
        sparrow_config.narrow_concavity_cutoff_ratio,
    );
    let instance = import_instance(&importer, &ext_sp_instance)
        .map_err(|e| format!("Failed to import probe instance: {:#}", e))?;

    let mut listener = WasmSolutionListener;
    let mut terminator = WasmTerminator::new();

    let solution = optimize(
        instance,
        rng,
        &mut listener,
        &mut terminator,
        &sparrow_config.expl_cfg,
        &sparrow_config.cmpr_cfg,
        None,
    )
    .map_err(|e| format!("Probe optimization failed: {:#}", e))?;

    let snapshot = solution.layout_snapshot();
    let ext_layout = export_layout_snapshot(snapshot, 0);
    let mut placements = Vec::with_capacity(ext_layout.placed_items.len());

    for (pi, ext_pi) in snapshot
        .placed_items()
        .values()
        .zip(ext_layout.placed_items.iter())
    {
        let ext_id = ext_pi.item_id;
        let outer = pi.item().area() as f64;
        let hole = hole_areas.get(&ext_id).copied().unwrap_or(0.0);
        let net_area = (outer - hole).max(0.0);
        let bbox = pi.shape().bbox();
        let (tx, ty) = ext_pi.transformation.translation;

        placements.push(Placement {
            item_id: ext_id as usize,
            x: tx as f64 + x_off,
            y: ty as f64 + y_off,
            rotation: ext_pi.transformation.rotation as f64,
            reflected: ext_pi.transformation.reflected,
            ext_transform: true,
            nested_in_hole_of: None,
            bbox_x_min: bbox.x_min as f64 + x_off,
            bbox_width: bbox.width() as f64,
            net_area,
        });
    }

    Ok(placements)
}

fn points_to_svg_attr(pts: &[(f64, f64)]) -> String {
    pts.iter()
        .map(|(x, y)| format!("{:.3},{:.3}", x, y))
        .collect::<Vec<_>>()
        .join(" ")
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

    let remnant_overlay = if usable_remnant_width >= MIN_USABLE_REMNANT_MM && width_used > 0.0 {
        let rx = width_used.min(sheet_w);
        let rw = usable_remnant_width.min((sheet_w - rx).max(0.0));
        if rw >= MIN_USABLE_REMNANT_MM {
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
    fallback_sheet_h: f64,
    global_layouts: &[Placement],
    outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
) -> String {
    render_composite_multi_sheet_svg_with_gap(mb, fallback_sheet_h, global_layouts, outer_by_id, 0.0)
}

pub(crate) fn render_composite_multi_sheet_svg_with_gap(
    mb: &MultiBinResult,
    fallback_sheet_h: f64,
    global_layouts: &[Placement],
    outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
    sheet_gap_mm: f64,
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

    for (i, b) in mb.bins.iter().enumerate() {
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

        if b.usable_remnant_width >= MIN_USABLE_REMNANT_MM {
            let rx = sx + b.width_used.min(bw);
            let rw = b.usable_remnant_width.min((bw - b.width_used).max(0.0));
            if rw >= MIN_USABLE_REMNANT_MM {
                sheet_rects.push(format!(
                    r##"<rect x="{rx:.2}" y="0" width="{rw:.2}" height="{bh:.2}" fill="#e8f5e9" fill-opacity="0.6" stroke="#2e7d32" stroke-dasharray="12 8" stroke-width="{stroke_w:.2}"/>"##
                ));
            }
        }

        cursor_x += bw;
        if i + 1 < mb.bins.len() {
            cursor_x += sheet_gap_mm;
        }
    }

    let total_w = cursor_x.max(200.0);
    let mut host_elems = Vec::new();
    let mut child_elems = Vec::new();

    for p in global_layouts {
        let Some(ring) = outer_by_id.get(&(p.item_id as u64)) else {
            continue;
        };
        let dt = DTransformation::new(
            (p.rotation as f32).to_radians(),
            (p.x as f32, p.y as f32),
        )
        .with_reflection(p.reflected);
        let (pts, _, _, _, _) = transform_ring_and_bbox(ring, &dt);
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

pub(crate) fn finalize_multi_bin_metrics(
    mut bins: Vec<BinResult>,
    ref_height: f64,
    ref_width: f64,
    unplaced: Vec<usize>,
) -> MultiBinResult {
    let total_sheets = bins.len();
    let mut total_sheet_area = 0.0_f64;
    let mut total_item_area = 0.0_f64;
    let mut remnant_sheets_used = 0usize;
    let mut remnant_area_mm2 = 0.0_f64;
    let mut standard_area_mm2 = 0.0_f64;

    let mut best_remnant_w = 0.0_f64;
    let mut best_remnant_h = 0.0_f64;
    let mut best_remnant_area = 0.0_f64;

    for b in bins.iter_mut() {
        let bin_sheet_area = (b.max_width * b.height).max(0.0);
        total_sheet_area += bin_sheet_area;
        total_item_area += b.utilization * bin_sheet_area;

        let raw_rem = (b.max_width - b.width_used).max(0.0);
        let rem_w = if raw_rem >= MIN_USABLE_REMNANT_MM {
            raw_rem
        } else {
            0.0
        };
        b.usable_remnant_width = rem_w;

        let rem_area = rem_w * b.height;
        if rem_w > 0.0 && rem_area >= best_remnant_area {
            best_remnant_area = rem_area;
            best_remnant_w = rem_w;
            best_remnant_h = b.height;
        }

        let billable_w = if rem_w > 0.0 {
            b.width_used.clamp(0.0, b.max_width)
        } else {
            b.max_width
        };
        let billable_area = billable_w * b.height;

        if b.is_remnant {
            remnant_sheets_used += 1;
            remnant_area_mm2 += billable_area;
        } else {
            standard_area_mm2 += billable_area;
        }
    }

    let overall_utilization = if total_sheet_area > 0.0 {
        total_item_area / total_sheet_area
    } else {
        0.0
    };

    let ref_sheet_area = (ref_width * ref_height).max(1.0);
    let effective_sheets = if total_sheets == 0 {
        0.0
    } else {
        (remnant_area_mm2 + standard_area_mm2) / ref_sheet_area
    };

    MultiBinResult {
        bins,
        total_sheets,
        overall_utilization,
        unplaced_item_ids: unplaced,
        effective_sheets,
        usable_remnant_width: best_remnant_w,
        usable_remnant_height: best_remnant_h,
        remnant_sheets_used,
        remnant_area_mm2,
        standard_area_mm2,
    }
}

/// Core nesting pipeline shared by both WASM (`run_nesting_wasm`) and native `cargo test`.
pub fn run_nesting_core(json_str: &str, config: &NestingConfig) -> Result<NestingResult, String> {
    let start_time = Instant::now();

    let norm = normalize_wasm_json(
        json_str,
        config.part_spacing,
        config.sheet_margin,
        config.rotation_mode.as_deref(),
    )?;

    let (hole_children, rem_demands) = if config.enable_part_in_hole.unwrap_or(true) {
        pre_nest_wasm_holes(&norm)?
    } else {
        (Vec::new(), norm.demands_by_id.clone())
    };

    let main_json = rebuild_demands_json(&norm.json_v2, &rem_demands)?;

    let use_hybrid_rect = config.enable_hybrid_rect.unwrap_or(true);
    let use_pre_pairing = config.enable_pre_pairing.unwrap_or(true);
    let enable_common_line = config.enable_common_line.unwrap_or(false);
    let common_line_kerf_mm = config.common_line_kerf_mm.unwrap_or(0.0).max(0.0);
    let mode = config.mode.clone().unwrap_or(OptimizationMode::Quick);

    // Phase 5: Assorted Multi-Size Sheets & Remnant-First Nesting Engine (synced with Desktop)
    if let Some(ref mb_cfg) = config.multi_bin {
        if crate::assorted_sheets::has_assorted_sheets(mb_cfg) {
            let total_secs = config.time_limit.unwrap_or(60).max(1);
            let total_budget = Duration::from_secs(total_secs);
            return crate::assorted_sheets::run_assorted_multi_sheet(
                &norm,
                &main_json,
                &hole_children,
                &rem_demands,
                config,
                mb_cfg,
                use_hybrid_rect,
                use_pre_pairing,
                enable_common_line,
                common_line_kerf_mm,
                total_budget,
                start_time,
            );
        }
    }

    // Phase 4: Pairwise Clustering + 5-rule MaxRects Hybrid Rectilinear Packer
    // Phase 2 (Lattice): Concave Periodic Single/Double-Lattice Strip Packer
    let mut rect_candidate: Option<NestingResult> = None;
    let mut lattice_candidate: Option<NestingResult> = None;
    if rem_demands.values().any(|&q| q > 0) {
        // Avoid running expensive `rect_packer` pair search on single-item non-orthogonal high-demand
        // concave batches where `rect_packer` cannot trigger and `lattice_packer` discovers its own
        // exact periodic pairs & herringbone lattices directly!
        let active_items: Vec<(u64, usize)> = rem_demands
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
                    !is_quasi_orthogonal(&pts)
                });

        if let Ok(cls) = pair_cluster::analyze_and_pair_items(
            &main_json,
            &norm.outer_by_id,
            &norm.hole_areas,
            &rem_demands,
            norm.sep as f32,
            use_pre_pairing && !skip_rect_pre_pair,
        ) {
            if use_hybrid_rect
                && (cls.ortho_area_ratio >= 0.85 || cls.quasi_ortho_area_ratio >= 0.85)
                && cls.effective_bbox_fill >= 0.85
            {
                rect_candidate = if let Some(ref mb_cfg) = config.multi_bin {
                    rect_packer::pack_rectilinear_multi_sheet(
                        &rem_demands,
                        &cls,
                        &norm.outer_by_id,
                        &hole_children,
                        norm.orig_h,
                        norm.sep,
                        config.sheet_margin,
                        mb_cfg,
                        enable_common_line,
                        common_line_kerf_mm,
                        start_time,
                    )
                } else {
                    rect_packer::pack_rectilinear_strip(
                        &rem_demands,
                        &cls,
                        &norm.outer_by_id,
                        &hole_children,
                        norm.orig_h,
                        norm.sep,
                        config.sheet_margin,
                        enable_common_line,
                        common_line_kerf_mm,
                        start_time,
                    )
                };

                // Fast-path return for:
                // 1. Strictly orthogonal batches (`ortho_area_ratio >= 0.85`), OR
                // 2. Opt-in Common-Line (`enable_common_line == true`) when rectilinear packer places
                //    100% of items with high utilization (since `sparrow` cannot pack at 0mm common-line).
                if let Some(rect_out) = rect_candidate.take() {
                    let co_edge_fast_return = enable_common_line
                        && rect_out.common_line_enabled == Some(true)
                        && rect_out
                            .multi_bin_result
                            .as_ref()
                            .is_none_or(|mb| mb.unplaced_item_ids.is_empty())
                        && rect_out.utilization >= 80.0;
                    if co_edge_fast_return
                        || (cls.ortho_area_ratio >= 0.85
                            && (cls.effective_bbox_fill >= 0.92
                                || matches!(mode, OptimizationMode::Quick)))
                    {
                        return Ok(rect_out);
                    }
                    rect_candidate = Some(rect_out);
                }
            } else if let Some(lat_item_id) =
                lattice_packer::qualifies_for_lattice(&rem_demands, &cls)
            {
                let lat_demand = rem_demands.get(&lat_item_id).copied().unwrap_or(0);
                if let Some(lat_out) = lattice_packer::try_pack_concave_lattice(
                    &main_json,
                    &rem_demands,
                    &cls,
                    &norm.outer_by_id,
                    &hole_children,
                    norm.orig_h,
                    norm.sep,
                    config.sheet_margin,
                    config.rotation_mode.as_deref(),
                    config.multi_bin.as_ref(),
                    start_time,
                ) {
                    if lattice_packer::should_fast_return_lattice(&lat_out, lat_demand) {
                        return Ok(lat_out);
                    }
                    lattice_candidate = Some(lat_out);
                }
            }
        }
    }

    let ext_sp_instance: ExtSPInstance = serde_json::from_str(&main_json)
        .map_err(|e| format!("Not a valid v2 strip packing instance: {}", e))?;

    let mut sparrow_config = DEFAULT_SPARROW_CONFIG;
    let total_secs = config.time_limit.unwrap_or(60);
    let remaining_budget = Duration::from_secs(total_secs)
        .saturating_sub(start_time.elapsed())
        .max(Duration::from_secs(1));
    sparrow_config.expl_cfg.time_limit = remaining_budget.mul_f32(EXPLORE_TIME_RATIO);
    sparrow_config.cmpr_cfg.time_limit = remaining_budget.mul_f32(COMPRESS_TIME_RATIO);
    sparrow_config.expl_cfg.separator_config.n_workers = 1;
    sparrow_config.cmpr_cfg.separator_config.n_workers = 1;

    match mode {
        OptimizationMode::Quick => {
            sparrow_config.expl_cfg.separator_config.strike_limit = 2;
            sparrow_config.expl_cfg.separator_config.iter_no_imprv_limit = 50;
            sparrow_config.cmpr_cfg.separator_config.strike_limit = 2;
            sparrow_config.cmpr_cfg.separator_config.iter_no_imprv_limit = 25;
            sparrow_config.expl_cfg.max_conseq_failed_attempts =
                Some(DEFAULT_MAX_CONSEQ_FAILS_EXPL);
            sparrow_config.cmpr_cfg.shrink_decay =
                ShrinkDecayStrategy::FailureBased(DEFAULT_FAIL_DECAY_RATIO_CMPR);
        }
        OptimizationMode::Production => {
            if config.use_early_termination {
                sparrow_config.expl_cfg.max_conseq_failed_attempts =
                    Some(DEFAULT_MAX_CONSEQ_FAILS_EXPL);
                sparrow_config.cmpr_cfg.shrink_decay =
                    ShrinkDecayStrategy::FailureBased(DEFAULT_FAIL_DECAY_RATIO_CMPR);
            }
        }
    }

    let rng = match config.seed {
        Some(seed) => Xoshiro256PlusPlus::seed_from_u64(seed),
        None => Xoshiro256PlusPlus::seed_from_u64(rand::random()),
    };

    let importer = Importer::new(
        sparrow_config.cde_config,
        sparrow_config.poly_simpl_tolerance,
        sparrow_config.narrow_concavity_cutoff_ratio,
    );
    let instance = import_instance(&importer, &ext_sp_instance)
        .map_err(|e| format!("Failed to import instance: {:#}", e))?;

    let mut listener = WasmSolutionListener;
    let mut terminator = WasmTerminator::new();

    let solution = optimize(
        instance,
        rng,
        &mut listener,
        &mut terminator,
        &sparrow_config.expl_cfg,
        &sparrow_config.cmpr_cfg,
        None,
    )
    .map_err(|e| format!("Optimization failed: {:#}", e))?;

    let computation_time = start_time.elapsed();
    let snapshot = solution.layout_snapshot();

    let raw_strip_width = solution.strip_width() as f64 + 2.0 * norm.x_off;
    let ext_layout = export_layout_snapshot(snapshot, 0);

    let mut host_groups: Vec<(Placement, Vec<Placement>)> =
        Vec::with_capacity(ext_layout.placed_items.len());
    let mut seen: HashMap<u64, usize> = HashMap::new();

    for (pi, ext_pi) in snapshot
        .placed_items()
        .values()
        .zip(ext_layout.placed_items.iter())
    {
        let ext_id = ext_pi.item_id;
        let copy_idx = {
            let e = seen.entry(ext_id).or_insert(0);
            let cur = *e;
            *e += 1;
            cur
        };
        let outer = pi.item().area() as f64;
        let hole = norm.hole_areas.get(&ext_id).copied().unwrap_or(0.0);
        let net_area = (outer - hole).max(0.0);
        let bbox = pi.shape().bbox();
        let (tx, ty) = ext_pi.transformation.translation;
        let host_tx = tx as f64 + norm.x_off;
        let host_ty = ty as f64 + norm.y_off;

        let host_placement = Placement {
            item_id: ext_id as usize,
            x: host_tx,
            y: host_ty,
            rotation: ext_pi.transformation.rotation as f64,
            reflected: ext_pi.transformation.reflected,
            ext_transform: true,
            nested_in_hole_of: None,
            bbox_x_min: bbox.x_min as f64 + norm.x_off,
            bbox_width: bbox.width() as f64,
            net_area,
        };

        let host_sheet_dt = DTransformation::new(
            ext_pi.transformation.rotation.to_radians(),
            (host_tx as f32, host_ty as f32),
        )
        .with_reflection(ext_pi.transformation.reflected);

        let mut attached_children = Vec::new();
        for ch in hole_children
            .iter()
            .filter(|c| c.host_id == ext_id && c.host_copy_idx == copy_idx)
        {
            let world_dt = compose_child_world_transform(&ch.local_ext_dt, &host_sheet_dt);
            let empty_r = Vec::new();
            let r = norm.outer_by_id.get(&ch.child_id).unwrap_or(&empty_r);
            let (_, bx_min, _, bw, _) = transform_ring_and_bbox(r, &world_dt);
            let (ctx, cty) = world_dt.translation();

            attached_children.push(Placement {
                item_id: ch.child_id as usize,
                x: ctx as f64,
                y: cty as f64,
                rotation: world_dt.rotation().to_degrees() as f64,
                reflected: world_dt.reflected,
                ext_transform: true,
                nested_in_hole_of: Some(ext_id as usize),
                bbox_x_min: bx_min,
                bbox_width: bw,
                net_area: ch.child_net_area,
            });
        }

        host_groups.push((host_placement, attached_children));
    }

    let (strip_width, placements, multi_bin_result, svg, shared_cut_mm) =
        if let Some(ref mb_cfg) = config.multi_bin {
            let (mb_res, global_placements) = split_strip_into_bins(
                &host_groups,
                norm.orig_h,
                norm.x_off,
                mb_cfg,
                &norm.outer_by_id,
            );
            let total_strip_w = if mb_res.total_sheets == 0 {
                0.0
            } else {
                ((mb_res.total_sheets - 1) as f64) * mb_cfg.max_sheet_width
                    + mb_res.bins.last().map(|b| b.width_used).unwrap_or(0.0)
            };
            let composite_svg = render_composite_multi_sheet_svg(
                &mb_res,
                norm.orig_h,
                &global_placements,
                &norm.outer_by_id,
            );
            let bin_shared: f64 = mb_res
                .bins
                .iter()
                .map(|b| {
                    rect_packer::compute_bin_shared_cut_length_mm(
                        &b.placed_items,
                        &norm.outer_by_id,
                        norm.sep,
                    )
                })
                .sum();
            (
                total_strip_w,
                global_placements,
                Some(mb_res),
                composite_svg,
                bin_shared,
            )
        } else {
            let mut flat = Vec::with_capacity(ext_layout.placed_items.len() + hole_children.len());
            let mut svg_items =
                Vec::with_capacity(ext_layout.placed_items.len() + hole_children.len());
            for (h, kids) in host_groups {
                if let Some(ring) = norm.outer_by_id.get(&(h.item_id as u64)) {
                    let dt = DTransformation::new(
                        (h.rotation as f32).to_radians(),
                        (h.x as f32, h.y as f32),
                    )
                    .with_reflection(h.reflected);
                    let (pts, _, _, _, _) = transform_ring_and_bbox(ring, &dt);
                    if !pts.is_empty() {
                        svg_items.push((h.item_id, pts, false));
                    }
                }
                flat.push(h);
                for ch in kids {
                    if let Some(ring) = norm.outer_by_id.get(&(ch.item_id as u64)) {
                        let dt = DTransformation::new(
                            (ch.rotation as f32).to_radians(),
                            (ch.x as f32, ch.y as f32),
                        )
                        .with_reflection(ch.reflected);
                        let (pts, _, _, _, _) = transform_ring_and_bbox(ring, &dt);
                        if !pts.is_empty() {
                            svg_items.push((ch.item_id, pts, true));
                        }
                    }
                    flat.push(ch);
                }
            }
            let net_sum: f64 = flat.iter().map(|p| p.net_area).sum();
            let util_ratio = if raw_strip_width * norm.orig_h > 0.0 {
                net_sum / (raw_strip_width * norm.orig_h)
            } else {
                0.0
            };
            let strip_svg = render_custom_sheet_svg_styled(
                raw_strip_width,
                norm.orig_h,
                0,
                util_ratio,
                &svg_items,
                None,
                false,
                raw_strip_width,
                0.0,
            );
            let sc = rect_packer::compute_shared_cut_length_mm(&flat, &norm.outer_by_id, norm.sep);
            (raw_strip_width, flat, None, strip_svg, sc)
        };

    let net_area_sum: f64 = placements.iter().map(|p| p.net_area).sum();
    let strip_area = strip_width * norm.orig_h;
    let utilization = if strip_area > 0.0 {
        (net_area_sum / strip_area) * 100.0
    } else {
        0.0
    };

    let sparrow_out = NestingResult {
        svg,
        utilization,
        strip_width,
        strip_height: norm.orig_h,
        placements,
        computation_time_secs: computation_time.as_secs_f64(),
        multi_bin_result,
        solver_used: Some("sparrow_wasm".to_string()),
        paired_items_count: None,
        shared_cut_length_mm: (shared_cut_mm > 1.0).then_some(shared_cut_mm),
        common_line_enabled: None,
    };

    // Monotonic Best-of-Solvers: only replace `sparrow_out` when a verified candidate strictly wins!
    let mut best_out = sparrow_out;
    if let Some(rect_out) = rect_candidate {
        if rect_packer::is_better_nesting_output(&rect_out, &best_out) {
            best_out = rect_out;
        }
    }
    if let Some(lat_out) = lattice_candidate {
        if rect_packer::is_better_nesting_output(&lat_out, &best_out) {
            best_out = lat_out;
        }
    }

    Ok(best_out)
}

#[wasm_bindgen]
pub fn run_nesting_wasm(json_str: &str, config_json: &str) -> Result<String, JsValue> {
    let config: NestingConfig = serde_json::from_str(config_json)
        .map_err(|e| JsValue::from_str(&format!("Failed to parse config: {}", e)))?;

    let result = run_nesting_core(json_str, &config).map_err(|e| JsValue::from_str(&e))?;

    serde_json::to_string(&result)
        .map_err(|e| JsValue::from_str(&format!("Failed to serialize result: {}", e)))
}

fn split_strip_into_bins(
    host_groups: &[(Placement, Vec<Placement>)],
    strip_height: f64,
    x_off: f64,
    config: &MultiBinConfig,
    outer_by_id: &HashMap<u64, Vec<(f32, f32)>>,
) -> (MultiBinResult, Vec<Placement>) {
    if host_groups.is_empty() || config.max_sheet_width <= 0.0 {
        return (
            MultiBinResult {
                bins: vec![],
                total_sheets: 0,
                overall_utilization: 0.0,
                unplaced_item_ids: vec![],
                effective_sheets: 0.0,
                usable_remnant_width: 0.0,
                usable_remnant_height: 0.0,
                remnant_sheets_used: 0,
                remnant_area_mm2: 0.0,
                standard_area_mm2: 0.0,
            },
            Vec::new(),
        );
    }

    let max_width = config.max_sheet_width;
    let eff_x_off = if x_off > 0.0 && (max_width - 2.0 * x_off) > 20.0 {
        x_off
    } else {
        0.0
    };
    let usable_w = max_width - 2.0 * eff_x_off;

    // Each bin stores `(BinPlacement, net_area, local_right_x, local_bbox_x_min, bbox_width)`
    let mut bin_items: Vec<Vec<(BinPlacement, f64, f64, f64, f64)>> = Vec::new();
    let mut unplaced = Vec::new();

    let mut sorted: Vec<&(Placement, Vec<Placement>)> = host_groups.iter().collect();
    sorted.sort_by(|a, b| {
        a.0.bbox_x_min
            .partial_cmp(&b.0.bbox_x_min)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    for (host, children) in sorted {
        let rel_left = (host.bbox_x_min - eff_x_off).max(0.0);
        let bin_index = (rel_left / usable_w).floor() as usize;
        let bin_strip_start = eff_x_off + (bin_index as f64) * usable_w;
        let bin_strip_end = bin_strip_start + usable_w;
        let host_right = host.bbox_x_min + host.bbox_width;

        if host.bbox_x_min < bin_strip_start - 1e-3 || host_right > bin_strip_end + 1e-3 {
            unplaced.push(host.item_id);
            for ch in children {
                unplaced.push(ch.item_id);
            }
            continue;
        }

        while bin_items.len() <= bin_index {
            bin_items.push(Vec::new());
        }
        let local_shift = (bin_index as f64) * usable_w;
        let host_local_x = host.x - local_shift;
        let host_local_bx = host.bbox_x_min - local_shift;
        let host_local_right = (host_right - local_shift).min(max_width);

        bin_items[bin_index].push((
            BinPlacement {
                item_id: host.item_id,
                x: host_local_x,
                y: host.y,
                rotation: host.rotation,
                original_strip_x: host.x,
                reflected: host.reflected,
                ext_transform: true,
                nested_in_hole_of: None,
            },
            host.net_area,
            host_local_right,
            host_local_bx,
            host.bbox_width,
        ));

        for ch in children {
            let ch_local_x = ch.x - local_shift;
            let ch_local_bx = ch.bbox_x_min - local_shift;
            let ch_local_right = (ch.bbox_x_min + ch.bbox_width - local_shift).min(max_width);
            bin_items[bin_index].push((
                BinPlacement {
                    item_id: ch.item_id,
                    x: ch_local_x,
                    y: ch.y,
                    rotation: ch.rotation,
                    original_strip_x: ch.x,
                    reflected: ch.reflected,
                    ext_transform: true,
                    nested_in_hole_of: ch.nested_in_hole_of,
                },
                ch.net_area,
                ch_local_right,
                ch_local_bx,
                ch.bbox_width,
            ));
        }
    }

    let sheet_area = max_width * strip_height;
    let mut bins: Vec<BinResult> = Vec::new();
    let mut global_placements: Vec<Placement> = Vec::new();

    for items in bin_items.into_iter().filter(|items| !items.is_empty()) {
        let sheet_idx = bins.len();
        let sheet_x_origin = (sheet_idx as f64) * max_width;
        let width_used = items.iter().map(|(_, _, r, _, _)| *r).fold(0.0_f64, f64::max);
        let bin_area: f64 = items.iter().map(|(_, a, _, _, _)| *a).sum();
        let util = if sheet_area > 0.0 {
            bin_area / sheet_area
        } else {
            0.0
        };
        let raw_rem = (max_width - width_used).max(0.0);
        let usable_rem_w = if raw_rem >= MIN_USABLE_REMNANT_MM {
            raw_rem
        } else {
            0.0
        };

        let mut placed_items = Vec::with_capacity(items.len());
        let mut svg_items = Vec::with_capacity(items.len());
        for (mut bp, net_area, _, local_bx, bw) in items {
            if let Some(ring) = outer_by_id.get(&(bp.item_id as u64)) {
                let dt = DTransformation::new(
                    (bp.rotation as f32).to_radians(),
                    (bp.x as f32, bp.y as f32),
                )
                .with_reflection(bp.reflected);
                let (pts, _, _, _, _) = transform_ring_and_bbox(ring, &dt);
                if !pts.is_empty() {
                    svg_items.push((bp.item_id, pts, bp.nested_in_hole_of.is_some()));
                }
            }
            bp.original_strip_x = sheet_x_origin + bp.x;
            global_placements.push(Placement {
                item_id: bp.item_id,
                x: sheet_x_origin + bp.x,
                y: bp.y,
                rotation: bp.rotation,
                reflected: bp.reflected,
                ext_transform: true,
                nested_in_hole_of: bp.nested_in_hole_of,
                bbox_x_min: sheet_x_origin + local_bx,
                bbox_width: bw,
                net_area,
            });
            placed_items.push(bp);
        }

        let sheet_svg = render_custom_sheet_svg_styled(
            max_width,
            strip_height,
            sheet_idx,
            util,
            &svg_items,
            None,
            false,
            width_used,
            usable_rem_w,
        );

        bins.push(BinResult {
            bin_index: sheet_idx,
            width_used,
            height: strip_height,
            max_width,
            placed_items,
            utilization: util,
            svg_string: Some(sheet_svg),
            sheet_id: None,
            sheet_label: None,
            is_remnant: false,
            usable_remnant_width: usable_rem_w,
        });
    }

    (
        finalize_multi_bin_metrics(bins, strip_height, max_width, unplaced),
        global_placements,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_arc_test(cx: f64, cy: f64, r: f64, start: f64, end: f64, segs: usize) -> Vec<(f64, f64)> {
        (0..=segs)
            .map(|i| {
                let a = start + (end - start) * (i as f64 / segs as f64);
                (cx + r * a.cos(), cy + r * a.sin())
            })
            .collect()
    }

    #[test]
    fn wasm_auto_rotation_classifies_quasi_orthogonal_vs_concave_and_triangles() {
        let abc_006 = vec![
            (20.0, 0.0),
            (150.0, 0.0),
            (150.0, 150.0),
            (20.0, 150.0),
            (0.0, 130.0),
            (0.0, 20.0),
        ];
        let mut abc_008 = vec![(0.0, 0.0)];
        abc_008.extend(sample_arc_test(
            56.0,
            14.0,
            14.0,
            -std::f64::consts::FRAC_PI_2,
            0.0,
            8,
        ));
        abc_008.extend(sample_arc_test(
            56.0,
            118.0,
            14.0,
            0.0,
            std::f64::consts::FRAC_PI_2,
            8,
        ));
        abc_008.push((0.0, 132.0));
        let abc_009 = vec![
            (8.0, 0.0),
            (34.0, 0.0),
            (34.0, 132.0),
            (8.0, 132.0),
            (0.0, 124.0),
            (0.0, 8.0),
        ];
        let abc_011 = vec![(0.0, 0.0), (100.0, 0.0), (0.0, 60.0)];

        // ruot_ga_coi_141 V-chevron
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

        let deep_l = vec![
            (0.0, 0.0),
            (320.0, 0.0),
            (320.0, 75.0),
            (85.0, 75.0),
            (85.0, 240.0),
            (0.0, 240.0),
        ];

        // Strict pure rectilinear (>= 0.96) stays strict
        assert!(!is_orthogonal_rectilinear(&abc_006));
        assert!(!is_orthogonal_rectilinear(&abc_008));
        assert!(!is_orthogonal_rectilinear(&abc_009));
        // Quasi-orthogonal (>= 0.78 ortho AND >= 0.78 rectangularity)
        assert!(is_quasi_orthogonal(&abc_006));
        assert!(is_quasi_orthogonal(&abc_008));
        assert!(is_quasi_orthogonal(&abc_009));
        assert!(!is_quasi_orthogonal(&abc_011));
        assert!(!is_quasi_orthogonal(&ruot_ga_coi_141));
        assert!(!is_quasi_orthogonal(&deep_l));

        let to_ring = |pts: &[(f64, f64)]| -> Value {
            json!(pts.iter().map(|(x, y)| json!([x, y])).collect::<Vec<_>>())
        };
        let raw = json!({
            "name": "wasm_auto_rot_test",
            "strip_height": 1510.0,
            "items": [
                { "id": 6, "demand": 1, "shape": { "type": "simple_polygon", "data": to_ring(&abc_006) } },
                { "id": 8, "demand": 1, "shape": { "type": "simple_polygon", "data": to_ring(&abc_008) } },
                { "id": 9, "demand": 1, "shape": { "type": "simple_polygon", "data": to_ring(&abc_009) } },
                { "id": 11, "demand": 1, "shape": { "type": "simple_polygon", "data": to_ring(&abc_011) } },
                { "id": 141, "demand": 1, "shape": { "type": "simple_polygon", "data": to_ring(&ruot_ga_coi_141) } },
                { "id": 200, "demand": 1, "shape": { "type": "simple_polygon", "data": to_ring(&deep_l) } }
            ]
        })
        .to_string();

        let norm = normalize_wasm_json(&raw, Some(2.0), None, Some("auto")).unwrap();
        let parsed: Value = serde_json::from_str(&norm.json_v2).unwrap();
        let steps: Vec<f64> = parsed["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|it| it["orientation"]["rotation"]["step"].as_f64().unwrap())
            .collect();
        assert_eq!(steps, vec![90.0, 90.0, 90.0, 15.0, 15.0, 15.0]);

        // Edge cases: empty, <3 vertices, zero-area collinear
        assert!(!is_quasi_orthogonal(&[]));
        assert!(!is_quasi_orthogonal(&[(0.0, 0.0), (10.0, 0.0)]));
        assert!(!is_quasi_orthogonal(&[(0.0, 0.0), (50.0, 0.0), (100.0, 0.0)]));
    }

    #[test]
    fn wasm_sparrow_path_renders_hole_children_svg_and_enforces_multi_sheet_margin() {
        // Host 200x200 with 120x120 central hole + child 50x50 nested inside hole
        let raw = json!({
            "name": "sparrow_svg_and_margin_test",
            "strip_height": 500.0,
            "items": [
                {
                    "id": 0,
                    "demand": 6,
                    "allowed_orientations": [0.0, 90.0, 180.0, 270.0],
                    "shape": {
                        "type": "polygon",
                        "data": {
                            "outer": [[0.0, 0.0], [200.0, 0.0], [200.0, 200.0], [0.0, 200.0]],
                            "inner": [[[40.0, 40.0], [160.0, 40.0], [160.0, 160.0], [40.0, 160.0]]]
                        }
                    }
                },
                {
                    "id": 1,
                    "demand": 6,
                    "allowed_orientations": [0.0, 90.0, 180.0, 270.0],
                    "shape": {
                        "type": "simple_polygon",
                        "data": [[0.0, 0.0], [50.0, 0.0], [50.0, 50.0], [0.0, 50.0]]
                    }
                }
            ]
        })
        .to_string();

        let cfg = NestingConfig {
            time_limit: Some(1),
            seed: Some(42),
            use_early_termination: true,
            n_workers: 1,
            mode: Some(OptimizationMode::Quick),
            multi_bin: Some(MultiBinConfig {
                max_sheet_width: 500.0,
                max_sheet_height: 500.0,
                sheets: None,
                allow_standard_fallback: None,
            }),
            part_spacing: Some(2.0),
            sheet_margin: Some(15.0),
            rotation_mode: Some("auto".to_string()),
            enable_part_in_hole: Some(true),
            enable_hybrid_rect: Some(false),
            enable_pre_pairing: Some(false),
            enable_common_line: Some(false),
            common_line_kerf_mm: Some(0.0),
        };

        let res = run_nesting_core(&raw, &cfg).unwrap();
        assert_eq!(res.solver_used.as_deref(), Some("sparrow_wasm"));
        assert!(
            res.svg.contains("<g id=\"hole_children\">"),
            "sparrow_wasm composite SVG must render hole_children"
        );
        let mb = res.multi_bin_result.expect("multi_bin_result present");
        assert!(mb.total_sheets >= 1);
        let ring0 = vec![(0.0_f32, 0.0), (200.0, 0.0), (200.0, 200.0), (0.0, 200.0)];
        let ring1 = vec![(0.0_f32, 0.0), (50.0, 0.0), (50.0, 50.0), (0.0, 50.0)];
        for b in &mb.bins {
            assert!(
                b.svg_string.as_deref().is_some_and(|s| s.contains("<svg")),
                "every sparrow_wasm bin must have an svg_string"
            );
            for bp in &b.placed_items {
                let ring = if bp.item_id == 0 { &ring0 } else { &ring1 };
                let dt = DTransformation::new(
                    (bp.rotation as f32).to_radians(),
                    (bp.x as f32, bp.y as f32),
                )
                .with_reflection(bp.reflected);
                let (_, bx, by, bw, bh) = transform_ring_and_bbox(ring, &dt);
                assert!(
                    bx >= 15.0 - 0.25 && bx + bw <= 500.0 - 15.0 + 0.25,
                    "bin {} item {} violated horizontal sheet_margin=15: [{:.2}, {:.2}]",
                    b.bin_index,
                    bp.item_id,
                    bx,
                    bx + bw
                );
                assert!(
                    by >= 15.0 - 0.25 && by + bh <= 500.0 - 15.0 + 0.25,
                    "bin {} item {} violated vertical sheet_margin=15: [{:.2}, {:.2}]",
                    b.bin_index,
                    bp.item_id,
                    by,
                    by + bh
                );
            }
            // No orphaned hole children without a host on the same bin
            let has_host = b.placed_items.iter().any(|p| p.nested_in_hole_of.is_none());
            let has_child = b.placed_items.iter().any(|p| p.nested_in_hole_of.is_some());
            if has_child {
                assert!(has_host, "hole child must never be orphaned on a bin without its host");
            }
        }
    }
}
