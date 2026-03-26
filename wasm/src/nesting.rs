//! Nesting engine module for WASM
//!
//! This module ports the core nesting logic from desktop app to WASM.
//! It uses the same sparrow + jagua-rs libraries to ensure identical behavior.

use jagua_rs::probs::spp::entities::{SPInstance, SPSolution};
use jagua_rs::probs::spp::io::ext_repr::ExtSPInstance;
use jagua_rs::probs::spp::io::import;
use jagua_rs::io::import::Importer;
use rand::SeedableRng;
use rand_xoshiro::Xoshiro256PlusPlus;
use sparrow::config::*;
use sparrow::consts::{
    DEFAULT_COMPRESS_TIME_RATIO, DEFAULT_EXPLORE_TIME_RATIO, DEFAULT_FAIL_DECAY_RATIO_CMPR,
    DEFAULT_MAX_CONSEQ_FAILS_EXPL,
};
use sparrow::optimizer::optimize;
use sparrow::util::terminator::Terminator;
use sparrow::util::listener::SolutionListener;
use sparrow::util::listener::ReportType;
use std::time::Duration;
use web_time::Instant; // Use web_time for WASM compatibility
use wasm_bindgen::prelude::*;
use serde::{Deserialize, Serialize};

/// Optimization mode
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OptimizationMode {
    Quick,
    Production,
}

/// Multi-bin configuration
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MultiBinConfig {
    pub max_sheet_width: f64,
    pub max_sheet_height: f64,
}

/// Nesting configuration for WASM
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NestingConfig {
    /// Time limit in seconds (default: 60 = 1 minute for web)
    pub time_limit: Option<u64>,
    /// Random seed for reproducibility
    pub seed: Option<u64>,
    /// Enable early termination when solution stabilizes
    pub use_early_termination: bool,
    /// Number of worker threads (always 1 for WASM)
    pub n_workers: usize,
    /// Optimization mode: quick (default) or production
    pub mode: Option<OptimizationMode>,
    /// Multi-bin configuration for splitting strip into fixed-size sheets
    pub multi_bin: Option<MultiBinConfig>,
}

impl Default for NestingConfig {
    fn default() -> Self {
        Self {
            time_limit: Some(60), // 1 minute default for web (faster than desktop's 5min)
            seed: None,
            use_early_termination: true, // Enable for faster web response
            n_workers: 1, // WASM is single-threaded
            mode: None,
            multi_bin: None,
        }
    }
}

/// Result of nesting optimization for WASM
#[derive(Debug, Serialize, Deserialize)]
pub struct NestingResult {
    /// SVG visualization of the nesting result
    pub svg: String,
    /// Utilization percentage
    pub utilization: f64,
    /// Strip width used
    pub strip_width: f64,
    /// Strip height used
    pub strip_height: f64,
    /// Placements data
    pub placements: Vec<Placement>,
    /// Computation time in seconds
    pub computation_time_secs: f64,
    /// Multi-bin splitting result (if multi_bin config was provided)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub multi_bin_result: Option<MultiBinResult>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Placement {
    pub item_id: usize,
    pub x: f64,
    pub y: f64,
    pub rotation: f64,
}

/// Multi-bin result
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MultiBinResult {
    pub bins: Vec<BinResult>,
    pub total_sheets: usize,
    pub overall_utilization: f64,
    pub unplaced_item_ids: Vec<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BinResult {
    pub bin_index: usize,
    pub width_used: f64,
    pub height: f64,
    pub max_width: f64,
    pub placed_items: Vec<BinPlacement>,
    pub utilization: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BinPlacement {
    pub item_id: usize,
    pub x: f64,
    pub y: f64,
    pub rotation: f64,
    pub original_strip_x: f64,
}

/// Terminator for WASM - compatible with sparrow's Terminator trait
pub struct WasmTerminator {
    deadline: Option<Instant>,
}

impl WasmTerminator {
    pub fn new() -> Self {
        Self {
            deadline: None,
        }
    }
}

impl Terminator for WasmTerminator {
    fn kill(&self) -> bool {
        if let Some(deadline) = self.deadline {
            Instant::now() > deadline
        } else {
            false
        }
    }

    fn new_timeout(&mut self, duration: Duration) {
        // Only set deadline if not already set (same logic as desktop)
        if self.deadline.is_none() {
            self.deadline = Some(Instant::now() + duration);
            web_sys::console::log_1(&format!("⏱️ Timeout set: {:?}", duration).into());
        }
    }

    fn timeout_at(&self) -> Option<Instant> {
        self.deadline
    }
}

/// Solution listener for WASM - logs progress to console
pub struct WasmSolutionListener {}

impl WasmSolutionListener {
    pub fn new() -> Self {
        Self {}
    }
}

impl SolutionListener for WasmSolutionListener {
    fn report(&mut self, _report_type: ReportType, solution: &SPSolution, _instance: &SPInstance) {
        // Log all solution updates
        web_sys::console::log_1(&format!(
            "Solution update: strip_width={:.2}",
            solution.strip_width()
        ).into());
    }
}

/// Core nesting function for WASM
///
/// Ports the exact logic from desktop's run_nesting() function
///
/// # Arguments
/// * `json_str` - JSON string containing the sparrow problem definition (ExtSPInstance format)
/// * `config_json` - JSON string containing NestingConfig
///
/// # Returns
/// * JSON string containing NestingResult
#[wasm_bindgen]
pub fn run_nesting_wasm(json_str: &str, config_json: &str) -> Result<String, JsValue> {
    // Enable console logging for debugging
    web_sys::console::log_1(&"Starting nesting optimization in WASM".into());

    let start_time = Instant::now();

    // Parse config
    let config: NestingConfig = serde_json::from_str(config_json)
        .map_err(|e| JsValue::from_str(&format!("Failed to parse config: {}", e)))?;

    web_sys::console::log_1(&format!("Config: time_limit={:?}s", config.time_limit).into());

    // Parse input JSON (same as desktop)
    let ext_sp_instance: ExtSPInstance = serde_json::from_str(json_str)
        .map_err(|e| {
            web_sys::console::error_1(&format!("JSON parsing error: {}", e).into());
            JsValue::from_str(&format!("Not a valid strip packing instance: {}", e))
        })?;

    // Configure optimization parameters (IDENTICAL to desktop)
    let mut sparrow_config = DEFAULT_SPARROW_CONFIG;

    // Set minimum item separation (1mm, same as desktop)
    sparrow_config.min_item_separation = Some(1.0);

    web_sys::console::log_1(&format!("min_item_separation = {:?}", sparrow_config.min_item_separation).into());

    let (explore_dur, compress_dur) = match config.time_limit {
        Some(time_limit) => {
            web_sys::console::log_1(&format!("Using time_limit: {}s", time_limit).into());
            (
                Duration::from_secs(time_limit).mul_f32(DEFAULT_EXPLORE_TIME_RATIO),
                Duration::from_secs(time_limit).mul_f32(DEFAULT_COMPRESS_TIME_RATIO),
            )
        },
        None => {
            web_sys::console::log_1(&"No time_limit, using default 60s".into());
            (
                Duration::from_secs(60).mul_f32(DEFAULT_EXPLORE_TIME_RATIO),
                Duration::from_secs(60).mul_f32(DEFAULT_COMPRESS_TIME_RATIO),
            )
        }
    };

    web_sys::console::log_1(&format!(
        "Phase durations: explore={}s, compress={}s",
        explore_dur.as_secs(),
        compress_dur.as_secs()
    ).into());

    sparrow_config.expl_cfg.time_limit = explore_dur;
    sparrow_config.cmpr_cfg.time_limit = compress_dur;

    sparrow_config.expl_cfg.separator_config.n_workers = config.n_workers;
    sparrow_config.cmpr_cfg.separator_config.n_workers = config.n_workers;

    // Configure optimization parameters based on mode
    let mode = config.mode.clone().unwrap_or(OptimizationMode::Quick);

    match mode {
        OptimizationMode::Quick => {
            // Aggressive reduction for fast quoting
            sparrow_config.expl_cfg.separator_config.strike_limit = 2;
            sparrow_config.expl_cfg.separator_config.iter_no_imprv_limit = 25;
            sparrow_config.cmpr_cfg.separator_config.strike_limit = 1;
            sparrow_config.cmpr_cfg.separator_config.iter_no_imprv_limit = 12;
            // Always enable early termination in quick mode
            sparrow_config.expl_cfg.max_conseq_failed_attempts =
                Some(DEFAULT_MAX_CONSEQ_FAILS_EXPL);
            sparrow_config.cmpr_cfg.shrink_decay =
                ShrinkDecayStrategy::FailureBased(DEFAULT_FAIL_DECAY_RATIO_CMPR);
            web_sys::console::log_1(&"Quick mode: reduced iterations, early termination ON".into());
        }
        OptimizationMode::Production => {
            // Keep sparrow defaults for full quality
            if config.use_early_termination {
                sparrow_config.expl_cfg.max_conseq_failed_attempts =
                    Some(DEFAULT_MAX_CONSEQ_FAILS_EXPL);
                sparrow_config.cmpr_cfg.shrink_decay =
                    ShrinkDecayStrategy::FailureBased(DEFAULT_FAIL_DECAY_RATIO_CMPR);
            }
            web_sys::console::log_1(&"Production mode: full quality optimization".into());
        }
    }

    // Setup RNG (same as desktop)
    let rng = match config.seed {
        Some(seed) => {
            web_sys::console::log_1(&format!("Using seed: {}", seed).into());
            Xoshiro256PlusPlus::seed_from_u64(seed)
        }
        None => {
            let seed = rand::random();
            web_sys::console::log_1(&format!("No seed provided, using: {}", seed).into());
            Xoshiro256PlusPlus::seed_from_u64(seed)
        }
    };

    // Import instance (same as desktop)
    let importer = Importer::new(
        sparrow_config.cde_config,
        sparrow_config.poly_simpl_tolerance,
        sparrow_config.min_item_separation,
        sparrow_config.narrow_concavity_cutoff_ratio,
    );

    web_sys::console::log_1(&format!("Importing {} items", ext_sp_instance.items.len()).into());

    let instance = import(&importer, &ext_sp_instance)
        .map_err(|e| {
            web_sys::console::error_1(&format!("Import error: {:?}", e).into());
            JsValue::from_str(&format!("Failed to import instance: {:?}", e))
        })?;

    web_sys::console::log_1(&format!(
        "Loaded instance {} with {} items",
        ext_sp_instance.name,
        instance.total_item_qty()
    ).into());

    // Run optimization (same as desktop)
    let mut listener = WasmSolutionListener::new();
    let mut terminator = WasmTerminator::new();

    let solution = optimize(
        instance.clone(),
        rng,
        &mut listener,
        &mut terminator,
        &sparrow_config.expl_cfg,
        &sparrow_config.cmpr_cfg,
    );

    let computation_time = start_time.elapsed();

    web_sys::console::log_1(&format!(
        "Optimization completed in {:.2}s",
        computation_time.as_secs_f64()
    ).into());

    // Generate SVG (same as desktop - using jagua_rs)
    use jagua_rs::io::svg::s_layout_to_svg;
    use sparrow::consts::DRAW_OPTIONS;

    let svg_doc = s_layout_to_svg(
        &solution.layout_snapshot,
        &instance,
        DRAW_OPTIONS,
        "",
    );

    let svg = svg_doc.to_string();

    // Calculate utilization (same as desktop serializer.rs)
    let strip_width = solution.strip_width() as f64;
    let strip_height = instance.base_strip.fixed_height as f64;

    // Total area of all items
    let total_item_area: f64 = instance.items.iter()
        .map(|(item, qty)| item.shape_orig.area() as f64 * (*qty as f64))
        .sum();

    let strip_area = strip_width * strip_height;
    let utilization = if strip_area > 0.0 {
        (total_item_area / strip_area) * 100.0
    } else {
        0.0
    };

    // Extract placements (same as desktop serializer.rs)
    let mut placements = Vec::new();
    let layout_snapshot = &solution.layout_snapshot;

    for (_key, placed_item) in layout_snapshot.placed_items.iter() {
        let item_id = placed_item.item_id;
        let d_transf = &placed_item.d_transf;

        let rotation_degrees = d_transf.rotation().to_degrees() as f64;
        let (pos_x, pos_y) = d_transf.translation();

        placements.push(Placement {
            item_id,
            x: pos_x as f64,
            y: pos_y as f64,
            rotation: rotation_degrees,
        });
    }

    // Multi-bin splitting (if configured)
    let multi_bin_result = if let Some(ref mb_config) = config.multi_bin {
        web_sys::console::log_1(&format!(
            "Running multi-bin split: max_sheet={}x{}mm",
            mb_config.max_sheet_width, mb_config.max_sheet_height
        ).into());

        Some(split_strip_into_bins(
            &placements,
            strip_width,
            strip_height,
            mb_config,
            &instance,
        ))
    } else {
        None
    };

    let result = NestingResult {
        svg,
        utilization,
        strip_width,
        strip_height: ext_sp_instance.strip_height as f64,
        placements,
        computation_time_secs: computation_time.as_secs_f64(),
        multi_bin_result,
    };

    // Serialize result to JSON
    serde_json::to_string(&result)
        .map_err(|e| JsValue::from_str(&format!("Failed to serialize result: {}", e)))
}

/// Split a strip packing result into multiple bins (sheets)
///
/// WASM version of the desktop multi_bin.rs algorithm.
/// Takes placements from a single long strip and distributes them
/// across multiple fixed-size sheets.
fn split_strip_into_bins(
    placements: &[Placement],
    strip_width: f64,
    strip_height: f64,
    config: &MultiBinConfig,
    instance: &SPInstance,
) -> MultiBinResult {
    if placements.is_empty() {
        return MultiBinResult {
            bins: vec![],
            total_sheets: 0,
            overall_utilization: 0.0,
            unplaced_item_ids: vec![],
        };
    }

    let max_width = config.max_sheet_width;
    let mut bin_items: Vec<Vec<(BinPlacement, f64)>> = Vec::new();
    let mut unplaced: Vec<usize> = Vec::new();

    // Sort placements by x position
    let mut sorted: Vec<&Placement> = placements.iter().collect();
    sorted.sort_by(|a, b| a.x.partial_cmp(&b.x).unwrap_or(std::cmp::Ordering::Equal));

    for p in sorted {
        // Get item dimensions from instance
        let (area, bbox_w, _bbox_h) = instance.items
            .iter()
            .find(|(item, _)| item.id == p.item_id)
            .map(|(item, _)| {
                let bbox = item.shape_orig.bbox;
                let w = (bbox.x_max - bbox.x_min) as f64;
                let h = (bbox.y_max - bbox.y_min) as f64;
                (item.shape_orig.area() as f64, w, h)
            })
            .unwrap_or((0.0, 0.0, 0.0));

        // Determine which bin this item belongs to
        let bin_index = if p.x < 0.0 { 0 } else { (p.x / max_width).floor() as usize };
        let bin_start_x = bin_index as f64 * max_width;
        let item_right_edge = p.x + bbox_w;
        let bin_end_x = bin_start_x + max_width;

        if item_right_edge > bin_end_x + 5.0 {
            // Item spans bin boundary
            unplaced.push(p.item_id);
            continue;
        }

        while bin_items.len() <= bin_index {
            bin_items.push(Vec::new());
        }

        let local_x = p.x - bin_start_x;
        bin_items[bin_index].push((
            BinPlacement {
                item_id: p.item_id,
                x: local_x,
                y: p.y,
                rotation: p.rotation,
                original_strip_x: p.x,
            },
            area,
        ));
    }

    // Build bin results
    let sheet_area = max_width * strip_height;
    let mut total_item_area = 0.0;

    let bin_results: Vec<BinResult> = bin_items
        .into_iter()
        .enumerate()
        .filter(|(_, items)| !items.is_empty())
        .map(|(idx, items)| {
            let width_used = items
                .iter()
                .map(|(p, _)| p.x + 5.0)
                .fold(0.0f64, f64::max);

            let bin_item_area: f64 = items.iter().map(|(_, area)| area).sum();
            total_item_area += bin_item_area;

            let utilization = if sheet_area > 0.0 {
                bin_item_area / sheet_area
            } else {
                0.0
            };

            let placed_items: Vec<BinPlacement> = items.into_iter().map(|(p, _)| p).collect();

            BinResult {
                bin_index: idx,
                width_used,
                height: strip_height,
                max_width,
                placed_items,
                utilization,
            }
        })
        .collect();

    let total_sheets = bin_results.len();
    let total_sheet_area = total_sheets as f64 * sheet_area;
    let overall_utilization = if total_sheet_area > 0.0 {
        total_item_area / total_sheet_area
    } else {
        0.0
    };

    web_sys::console::log_1(&format!(
        "Multi-bin: {} sheets, {:.1}% utilization, {} unplaced",
        total_sheets,
        overall_utilization * 100.0,
        unplaced.len()
    ).into());

    MultiBinResult {
        bins: bin_results,
        total_sheets,
        overall_utilization,
        unplaced_item_ids: unplaced,
    }
}
