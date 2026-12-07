//! Automated Nesting Benchmark Harness (`nesting-bench`)
//!
//! Evaluates nesting quality, true net utilization (hole-subtracted),
//! effective sheet consumption (with usable remnant credit), and multi-seed
//! stability across the Golden Dataset fixtures.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use smart_cut_quote_lib::nesting_engine::{run_nesting_engine, NestingInput};
use std::collections::HashMap;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};

const DEFAULT_SEEDS: [u64; 5] = [42, 43, 44, 45, 46];
const STANDARD_SHEET_WIDTH_MM: f64 = 2440.0;
const MIN_USABLE_REMNANT_WIDTH_MM: f64 = 300.0;

#[derive(Debug, Serialize, Deserialize)]
struct BenchSuiteReport {
    label: String,
    timestamp_utc: String,
    time_limit_secs: u64,
    seeds: Vec<u64>,
    mode: String,
    rotation_mode: Option<String>,
    cases: Vec<CaseSummary>,
}

#[derive(Debug, Serialize, Deserialize)]
struct CaseSummary {
    case_name: String,
    fixture_file: String,
    strip_height_mm: f64,
    part_spacing_mm: Option<f64>,
    sheet_margin_mm: Option<f64>,
    requested_items: usize,
    total_outer_area_mm2: f64,
    total_hole_area_mm2: f64,
    total_net_area_mm2: f64,
    all_runs_complete: bool,
    median_strip_width_mm: f64,
    best_strip_width_mm: f64,
    worst_strip_width_mm: f64,
    stddev_strip_width_mm: f64,
    median_true_net_utilization_pct: f64,
    best_true_net_utilization_pct: f64,
    median_reported_utilization_pct: f64,
    median_effective_sheets_2440: f64,
    median_wall_time_secs: f64,
    multi_bin_unplaced_total: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    solver_used: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    paired_items_count: Option<usize>,
    median_shared_cut_mm: f64,
    runs: Vec<SingleRunMetrics>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SingleRunMetrics {
    seed: u64,
    strip_width_mm: f64,
    items_placed: usize,
    items_requested: usize,
    all_placed: bool,
    true_net_utilization_pct: f64,
    reported_utilization_pct: f64,
    effective_sheets_2440: f64,
    wall_time_secs: f64,
    multi_bin_sheets: Option<usize>,
    multi_bin_unplaced: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    solver_used: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    paired_items_count: Option<usize>,
    shared_cut_mm: f64,
}

#[derive(Debug, Clone)]
struct ItemGeometryStats {
    demand: usize,
    outer_area: f64,
    hole_area: f64,
    net_area: f64,
}

fn shoelace_area(points: &[(f64, f64)]) -> f64 {
    if points.len() < 3 {
        return 0.0;
    }
    let mut sum = 0.0;
    for i in 0..points.len() {
        let (x1, y1) = points[i];
        let (x2, y2) = points[(i + 1) % points.len()];
        sum += x1 * y2 - x2 * y1;
    }
    0.5 * sum.abs()
}

fn parse_ring(val: &Value) -> Vec<(f64, f64)> {
    val.as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|pt| {
                    let coords = pt.as_array()?;
                    if coords.len() >= 2 {
                        Some((coords[0].as_f64()?, coords[1].as_f64()?))
                    } else {
                        None
                    }
                })
                .collect()
        })
        .unwrap_or_default()
}

fn analyze_fixture_geometry(raw_json: &str) -> (f64, HashMap<usize, ItemGeometryStats>) {
    let v: Value = serde_json::from_str(raw_json).expect("Invalid fixture JSON");
    let strip_height = v["strip_height"].as_f64().unwrap_or(1000.0);
    let mut map = HashMap::new();

    if let Some(items) = v["items"].as_array() {
        for item in items {
            let id = item["id"].as_u64().unwrap_or(0) as usize;
            let demand = item["demand"].as_u64().unwrap_or(1) as usize;
            let shape_type = item["shape"]["type"].as_str().unwrap_or("simple_polygon");

            let (outer_area, hole_area) = if shape_type == "polygon" {
                let outer = parse_ring(&item["shape"]["data"]["outer"]);
                let inner_sum: f64 = item["shape"]["data"]["inner"]
                    .as_array()
                    .map(|holes| holes.iter().map(|h| shoelace_area(&parse_ring(h))).sum())
                    .unwrap_or(0.0);
                (shoelace_area(&outer), inner_sum)
            } else {
                let outer = parse_ring(&item["shape"]["data"]);
                (shoelace_area(&outer), 0.0)
            };

            let net_area = (outer_area - hole_area).max(0.0);
            map.insert(
                id,
                ItemGeometryStats {
                    demand,
                    outer_area,
                    hole_area,
                    net_area,
                },
            );
        }
    }

    (strip_height, map)
}

fn compute_effective_sheets(strip_width: f64, sheet_width: f64, min_remnant: f64) -> f64 {
    if strip_width <= 0.0 || sheet_width <= 0.0 {
        return 0.0;
    }
    let full_sheets = (strip_width / sheet_width).floor();
    let remainder = strip_width - full_sheets * sheet_width;
    if remainder <= 1e-6 {
        full_sheets
    } else if (sheet_width - remainder) >= min_remnant {
        full_sheets + (remainder / sheet_width)
    } else {
        full_sheets + 1.0
    }
}

fn median(values: &[f64]) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let mid = sorted.len() / 2;
    if sorted.len() % 2 == 1 {
        sorted[mid]
    } else {
        0.5 * (sorted[mid - 1] + sorted[mid])
    }
}

fn stddev(values: &[f64]) -> f64 {
    if values.len() <= 1 {
        return 0.0;
    }
    let avg = values.iter().sum::<f64>() / values.len() as f64;
    let var = values.iter().map(|x| (x - avg).powi(2)).sum::<f64>() / values.len() as f64;
    var.sqrt()
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let mut out_path = PathBuf::from("../../debug_output/nesting-bench/report.json");
    let mut label = String::from("benchmark");
    let mut time_limit: u64 = 4;
    let mut mode = String::from("production");
    let mut rotation_mode: Option<String> = None;
    let mut use_tech_spacing = false;

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--out" if i + 1 < args.len() => {
                out_path = PathBuf::from(&args[i + 1]);
                i += 2;
            }
            "--label" if i + 1 < args.len() => {
                label = args[i + 1].clone();
                i += 2;
            }
            "--time-limit" if i + 1 < args.len() => {
                time_limit = args[i + 1].parse().expect("Invalid --time-limit");
                i += 2;
            }
            "--mode" if i + 1 < args.len() => {
                mode = args[i + 1].clone();
                i += 2;
            }
            "--rotation-mode" if i + 1 < args.len() => {
                rotation_mode = Some(args[i + 1].clone());
                i += 2;
            }
            "--use-tech-spacing" => {
                use_tech_spacing = true;
                i += 1;
            }
            _ => {
                i += 1;
            }
        }
    }

    let fixtures_dir = Path::new("tests/fixtures/nesting");
    let case_defs: Vec<(&str, Option<f64>, Option<f64>, bool)> = vec![
        ("case1_mixed_angles.json", Some(3.0), Some(8.0), false),
        ("case2_flanges_with_holes.json", Some(4.0), Some(10.0), false),
        ("case3_multi_sheet_enclosure.json", Some(3.0), Some(8.0), true),
        ("case4_thick_plate_gussets.json", Some(8.0), Some(15.0), false),
    ];

    println!("============================================================");
    println!(
        " NESTING BENCHMARK HARNESS | label={} | time_limit={}s | seeds={:?}",
        label, time_limit, DEFAULT_SEEDS
    );
    println!("============================================================");

    let mut case_summaries = Vec::new();

    for (file_name, tech_spacing, tech_margin, enable_multi_bin) in case_defs {
        let path = fixtures_dir.join(file_name);
        let raw_json = fs::read_to_string(&path)
            .unwrap_or_else(|e| panic!("Failed to read fixture {}: {}", path.display(), e));

        let (strip_height, geom_map) = analyze_fixture_geometry(&raw_json);
        let requested_items: usize = geom_map.values().map(|g| g.demand).sum();
        let total_outer_area: f64 = geom_map.values().map(|g| g.outer_area * g.demand as f64).sum();
        let total_hole_area: f64 = geom_map.values().map(|g| g.hole_area * g.demand as f64).sum();
        let total_net_area: f64 = geom_map.values().map(|g| g.net_area * g.demand as f64).sum();

        let applied_spacing = if use_tech_spacing { tech_spacing } else { None };
        let applied_margin = if use_tech_spacing { tech_margin } else { None };

        let mut runs = Vec::new();
        for &seed in &DEFAULT_SEEDS {
            let mb_val = if enable_multi_bin {
                json!({
                    "max_sheet_width": STANDARD_SHEET_WIDTH_MM,
                    "max_sheet_height": strip_height,
                    "spacing": applied_spacing.unwrap_or(5.0)
                })
            } else {
                Value::Null
            };

            let payload = json!({
                "json_input": raw_json,
                "time_limit": time_limit,
                "seed": seed,
                "use_early_termination": false,
                "n_workers": 4,
                "mode": mode,
                "multi_bin": mb_val,
                "part_spacing": applied_spacing,
                "sheet_margin": applied_margin,
                "rotation_mode": rotation_mode,
            });

            let input: NestingInput =
                serde_json::from_value(payload).expect("Failed to deserialize NestingInput");
            let output = run_nesting_engine(input)
                .unwrap_or_else(|e| panic!("Nesting failed on {} seed {}: {}", file_name, seed, e));

            // Sum true net area ONLY over actually placed items
            let placed_net_area: f64 = output
                .layouts
                .iter()
                .map(|p| geom_map.get(&p.item_id).map(|g| g.net_area).unwrap_or(0.0))
                .sum();

            let strip_area = output.strip_width * strip_height;
            let true_net_util_pct = if strip_area > 0.0 {
                (placed_net_area / strip_area) * 100.0
            } else {
                0.0
            };

            let eff_sheets = compute_effective_sheets(
                output.strip_width,
                STANDARD_SHEET_WIDTH_MM,
                MIN_USABLE_REMNANT_WIDTH_MM,
            );

            let (mb_sheets, mb_unplaced) = match &output.multi_bin_result {
                Some(mb) => (Some(mb.total_sheets), mb.unplaced_item_ids.len()),
                None => (None, 0),
            };

            runs.push(SingleRunMetrics {
                seed,
                strip_width_mm: output.strip_width,
                items_placed: output.total_items_placed,
                items_requested: requested_items,
                all_placed: output.total_items_placed == requested_items,
                true_net_utilization_pct: true_net_util_pct,
                reported_utilization_pct: output.utilization * 100.0,
                effective_sheets_2440: eff_sheets,
                wall_time_secs: output.computation_time_secs,
                multi_bin_sheets: mb_sheets,
                multi_bin_unplaced: mb_unplaced,
                solver_used: output.solver_used.clone(),
                paired_items_count: output.paired_items_count,
                shared_cut_mm: output.shared_cut_length_mm.unwrap_or(0.0),
            });
        }

        let widths: Vec<f64> = runs.iter().map(|r| r.strip_width_mm).collect();
        let net_utils: Vec<f64> = runs.iter().map(|r| r.true_net_utilization_pct).collect();
        let rep_utils: Vec<f64> = runs.iter().map(|r| r.reported_utilization_pct).collect();
        let eff_sheets_vec: Vec<f64> = runs.iter().map(|r| r.effective_sheets_2440).collect();
        let wall_times: Vec<f64> = runs.iter().map(|r| r.wall_time_secs).collect();
        let shared_cuts: Vec<f64> = runs.iter().map(|r| r.shared_cut_mm).collect();
        let mb_unplaced_total: usize = runs.iter().map(|r| r.multi_bin_unplaced).sum();
        let solver_used = runs.first().and_then(|r| r.solver_used.clone());
        let paired_items_count = runs.first().and_then(|r| r.paired_items_count);

        let summary = CaseSummary {
            case_name: file_name.trim_end_matches(".json").to_string(),
            fixture_file: file_name.to_string(),
            strip_height_mm: strip_height,
            part_spacing_mm: applied_spacing,
            sheet_margin_mm: applied_margin,
            requested_items,
            total_outer_area_mm2: total_outer_area,
            total_hole_area_mm2: total_hole_area,
            total_net_area_mm2: total_net_area,
            all_runs_complete: runs.iter().all(|r| r.all_placed),
            median_strip_width_mm: median(&widths),
            best_strip_width_mm: widths.iter().cloned().fold(f64::INFINITY, f64::min),
            worst_strip_width_mm: widths.iter().cloned().fold(0.0, f64::max),
            stddev_strip_width_mm: stddev(&widths),
            median_true_net_utilization_pct: median(&net_utils),
            best_true_net_utilization_pct: net_utils.iter().cloned().fold(0.0, f64::max),
            median_reported_utilization_pct: median(&rep_utils),
            median_effective_sheets_2440: median(&eff_sheets_vec),
            median_wall_time_secs: median(&wall_times),
            multi_bin_unplaced_total: mb_unplaced_total,
            solver_used,
            paired_items_count,
            median_shared_cut_mm: median(&shared_cuts),
            runs,
        };

        println!(
            "📊 {:<28} | Width: {:>8.2} mm (±{:.2}) | Net Util: {:>5.2}% | EffSheets: {:>5.3} | Time: {:>5.3}s | CoEdge: {:>5.0}mm | Solver: {}",
            summary.case_name,
            summary.median_strip_width_mm,
            summary.stddev_strip_width_mm,
            summary.median_true_net_utilization_pct,
            summary.median_effective_sheets_2440,
            summary.median_wall_time_secs,
            summary.median_shared_cut_mm,
            summary.solver_used.as_deref().unwrap_or("sparrow")
        );

        case_summaries.push(summary);
    }

    let report = BenchSuiteReport {
        label,
        timestamp_utc: chrono::Utc::now().to_rfc3339(),
        time_limit_secs: time_limit,
        seeds: DEFAULT_SEEDS.to_vec(),
        mode,
        rotation_mode,
        cases: case_summaries,
    };

    if let Some(parent) = out_path.parent() {
        fs::create_dir_all(parent).expect("Failed to create output directory");
    }
    let pretty = serde_json::to_string_pretty(&report).expect("Failed to serialize report");
    fs::write(&out_path, pretty).expect("Failed to write report JSON");
    println!("✅ Saved benchmark report to {}", out_path.display());
}
