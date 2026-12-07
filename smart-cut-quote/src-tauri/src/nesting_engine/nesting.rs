//! Platform-agnostic core nesting logic (`sparrow` v0.3 + `jagua-rs` v2.0)

use anyhow::{Context, Result};
use jagua_rs::io::import::Importer;
use jagua_rs::probs::spp::entities::{SPInstance, SPSolution};
use jagua_rs::probs::spp::io::ext_repr::ExtSPInstance;
use log::{info, warn};
use rand::rngs::Xoshiro256PlusPlus;
use rand::SeedableRng;
use sparrow::config::*;
use sparrow::consts::{DEFAULT_FAIL_DECAY_RATIO_CMPR, DEFAULT_MAX_CONSEQ_FAILS_EXPL};
use sparrow::optimizer::optimize;
use sparrow::util::listener::SolutionListener;
use sparrow::util::terminator::Terminator;
use std::time::Duration;

const EXPLORE_TIME_RATIO: f32 = 0.70;
const COMPRESS_TIME_RATIO: f32 = 0.30;

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OptimizationMode {
    Quick,
    Production,
}

impl Default for OptimizationMode {
    fn default() -> Self {
        Self::Quick
    }
}

#[derive(Debug, Clone)]
pub struct NestingConfig {
    pub time_limit: Option<u64>,
    pub seed: Option<u64>,
    pub use_early_termination: bool,
    pub n_workers: usize,
    pub mode: OptimizationMode,
    pub part_spacing: Option<f64>,
    pub sheet_margin: Option<f64>,
    pub rotation_mode: Option<String>,
}

impl Default for NestingConfig {
    fn default() -> Self {
        Self {
            time_limit: Some(300),
            seed: None,
            use_early_termination: false,
            n_workers: 1,
            mode: OptimizationMode::Quick,
            part_spacing: None,
            sheet_margin: None,
            rotation_mode: None,
        }
    }
}

pub struct NestingResult {
    pub solution: SPSolution,
    pub instance: SPInstance,
    pub ext_instance: ExtSPInstance,
    pub computation_time: Duration,
}

/// Run `sparrow` optimization on an already-normalized `jagua-rs` v2 JSON string (`ExtSPInstance`).
pub fn run_nesting_v2_json<L: SolutionListener, T: Terminator>(
    json_v2: &str,
    config: &NestingConfig,
    time_budget: Duration,
    listener: &mut L,
    terminator: &mut T,
) -> Result<NestingResult> {
    let start_time = std::time::Instant::now();

    let ext_sp_instance: ExtSPInstance = serde_json::from_str(json_v2)
        .context("not a valid v2 strip packing instance (ExtSPInstance)")?;

    let mut sparrow_config = DEFAULT_SPARROW_CONFIG;
    let explore_dur = time_budget.mul_f32(EXPLORE_TIME_RATIO);
    let compress_dur = time_budget.mul_f32(COMPRESS_TIME_RATIO);

    info!(
        "[MAIN] explore={:.2}s, compress={:.2}s, items={}",
        explore_dur.as_secs_f32(),
        compress_dur.as_secs_f32(),
        ext_sp_instance.items.len()
    );

    sparrow_config.expl_cfg.time_limit = explore_dur;
    sparrow_config.cmpr_cfg.time_limit = compress_dur;
    sparrow_config.expl_cfg.separator_config.n_workers = config.n_workers.max(1);
    sparrow_config.cmpr_cfg.separator_config.n_workers = config.n_workers.max(1);

    match config.mode {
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
        None => {
            let seed: u64 = rand::random();
            warn!("[MAIN] no seed provided, using: {}", seed);
            Xoshiro256PlusPlus::seed_from_u64(seed)
        }
    };

    let importer = Importer::new(
        sparrow_config.cde_config,
        sparrow_config.poly_simpl_tolerance,
        sparrow_config.narrow_concavity_cutoff_ratio,
    );

    let instance = jagua_rs::probs::spp::io::import_instance(&importer, &ext_sp_instance)
        .context("Failed to import v2 strip packing instance")?;

    let solution = optimize(
        instance.clone(),
        rng,
        listener,
        terminator,
        &sparrow_config.expl_cfg,
        &sparrow_config.cmpr_cfg,
        None,
    )
    .context("Sparrow optimization failed")?;

    Ok(NestingResult {
        solution,
        instance,
        ext_instance: ext_sp_instance,
        computation_time: start_time.elapsed(),
    })
}

/// Legacy-compatible entry point that normalizes raw JSON then runs `sparrow`.
pub fn run_nesting<L: SolutionListener, T: Terminator>(
    json_str: &str,
    config: &NestingConfig,
    listener: &mut L,
    terminator: &mut T,
) -> Result<NestingResult> {
    let norm = super::json_compat::normalize_sparrow_json_v2(
        json_str,
        config.part_spacing,
        config.sheet_margin,
        config.rotation_mode.as_deref(),
    )?;
    let budget = Duration::from_secs(config.time_limit.unwrap_or(600));
    run_nesting_v2_json(&norm.json_v2, config, budget, listener, terminator)
}
