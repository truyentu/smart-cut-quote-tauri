# Nesting Engine Improvements - Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Cải thiện nesting engine với multi-bin packing, chế độ tối ưu production-grade, hoàn thiện WASM port, và thêm Edit Cost window với hiển thị lợi nhuận live.

**Architecture:** Project hiện tại dùng sparrow + jagua-rs (true-shape NFP strip packing). Cải thiện tập trung vào 4 mảng: (1) Multi-bin - chia strip dài thành nhiều tấm vật liệu thực tế, (2) Dual-mode optimization - quoting nhanh vs production chính xác, (3) Hoàn thiện WASM cho web app, (4) Edit Cost UI với profit tracking live.

**Tech Stack:** Rust (sparrow/jagua-rs), TypeScript/React (MUI), Zustand, Tauri, wasm-pack

---

## Tổng quan các Task

| # | Task | Độ phức tạp | Phụ thuộc |
|---|------|------------|-----------|
| 1 | Multi-Bin Packing (Rust backend) | Cao | Không |
| 2 | Multi-Bin Frontend Integration | Trung bình | Task 1 |
| 3 | Dual-Mode Optimization (Quick/Production) | Trung bình | Không |
| 4 | Dual-Mode Frontend UI | Thấp | Task 3 |
| 5 | WASM Port - Hoàn thiện lib.rs | Trung bình | Không |
| 6 | WASM Port - Web App Integration | Cao | Task 5 |
| 7 | Edit Cost Window - Backend & Service | Trung bình | Không |
| 8 | Edit Cost Window - UI Component | Cao | Task 7 |

**Có thể chạy song song:** Task 1 + Task 3 + Task 5 + Task 7 (4 track độc lập)

---

## Task 1: Multi-Bin Packing (Rust Backend)

**Mục tiêu:** Khi strip packing cho kết quả strip dài hơn tấm vật liệu thực tế (VD: 6000mm), tự động chia thành nhiều tấm (bins) và báo cáo số tấm cần thiết.

**Files:**
- Create: `smart-cut-quote/src-tauri/src/nesting_engine/multi_bin.rs`
- Modify: `smart-cut-quote/src-tauri/src/nesting_engine/mod.rs`
- Modify: `smart-cut-quote/src-tauri/src/nesting_engine/serializer.rs`

### Giải thích approach

Sparrow chỉ hỗ trợ strip packing (1 strip dài vô hạn). Thay vì thay đổi core algorithm (rất phức tạp), ta sẽ:
1. Chạy strip packing bình thường (cho tất cả items vào 1 strip)
2. Post-process: cắt strip dài thành nhiều bin có kích thước cố định
3. Nếu có item bị cắt ngang giữa 2 bin → chạy lại nesting cho items chưa đặt được

### Step 1: Tạo multi_bin.rs với struct và logic cơ bản

```rust
// smart-cut-quote/src-tauri/src/nesting_engine/multi_bin.rs

use serde::{Deserialize, Serialize};

/// Configuration for multi-bin splitting
#[derive(Debug, Clone, Deserialize)]
pub struct MultiBinConfig {
    /// Maximum sheet width in mm (e.g., 2440 for standard sheet)
    pub max_sheet_width: f64,
    /// Maximum sheet height in mm (e.g., 1220 for standard sheet)
    pub max_sheet_height: f64,
    /// Part spacing / kerf allowance in mm
    pub spacing: f64,
}

/// Result of multi-bin splitting
#[derive(Debug, Clone, Serialize)]
pub struct MultiBinResult {
    /// Individual bin results
    pub bins: Vec<BinResult>,
    /// Total number of sheets needed
    pub total_sheets: usize,
    /// Overall utilization across all sheets
    pub overall_utilization: f64,
    /// IDs of items that couldn't be placed on any sheet
    pub unplaced_item_ids: Vec<usize>,
}

/// Single bin (sheet) result
#[derive(Debug, Clone, Serialize)]
pub struct BinResult {
    /// Bin index (0-based)
    pub bin_index: usize,
    /// Sheet width used (mm)
    pub width_used: f64,
    /// Sheet height (fixed, from config)
    pub height: f64,
    /// Items placed on this bin
    pub placed_items: Vec<BinPlacement>,
    /// Utilization of this specific sheet
    pub utilization: f64,
    /// SVG visualization of this bin
    pub svg_string: Option<String>,
}

/// Item placement within a bin
#[derive(Debug, Clone, Serialize)]
pub struct BinPlacement {
    pub item_id: usize,
    pub x: f64,
    pub y: f64,
    pub rotation_degrees: f64,
    /// Original x in the strip (before splitting)
    pub original_strip_x: f64,
}

/// Split a strip packing result into multiple bins (sheets)
///
/// Takes the placements from a single long strip and distributes them
/// across multiple fixed-size sheets.
///
/// # Algorithm
/// 1. Sort placements by x position (left to right along strip)
/// 2. Assign each item to a bin based on its x position
/// 3. An item belongs to bin N if its LEFT edge falls within bin N's x-range
/// 4. If an item SPANS two bins (right edge exceeds bin boundary),
///    it's flagged as unplaced for re-nesting
/// 5. Adjust x coordinates: subtract bin_index * max_sheet_width
pub fn split_strip_into_bins(
    placements: &[(usize, f64, f64, f64, f64, f64)], // (item_id, x, y, rotation, width, height)
    strip_height: f64,
    config: &MultiBinConfig,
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
    let mut bins: Vec<Vec<BinPlacement>> = Vec::new();
    let mut unplaced: Vec<usize> = Vec::new();

    for &(item_id, x, y, rotation, item_w, item_h) in placements {
        // Determine which bin this item's left edge belongs to
        let bin_index = (x / max_width).floor() as usize;

        // Check if item fits entirely within this bin
        let bin_start_x = bin_index as f64 * max_width;
        let item_right_edge = x + item_w;
        let bin_end_x = bin_start_x + max_width;

        if item_right_edge > bin_end_x + config.spacing {
            // Item spans across bin boundary - mark as unplaced
            unplaced.push(item_id);
            continue;
        }

        // Ensure bins vector is large enough
        while bins.len() <= bin_index {
            bins.push(Vec::new());
        }

        // Adjust x coordinate relative to this bin
        let local_x = x - bin_start_x;

        bins[bin_index].push(BinPlacement {
            item_id,
            x: local_x,
            y,
            rotation_degrees: rotation,
            original_strip_x: x,
        });
    }

    // Calculate utilization for each bin
    let bin_results: Vec<BinResult> = bins
        .into_iter()
        .enumerate()
        .filter(|(_, items)| !items.is_empty())
        .map(|(idx, items)| {
            let max_x = items.iter()
                .map(|p| p.x + config.spacing) // approximate
                .fold(0.0f64, f64::max);

            let sheet_area = max_width * strip_height;
            // Rough utilization estimate (real calculation needs item areas)
            let utilization = if sheet_area > 0.0 {
                (max_x * strip_height) / sheet_area
            } else {
                0.0
            };

            BinResult {
                bin_index: idx,
                width_used: max_x,
                height: strip_height,
                placed_items: items,
                utilization,
                svg_string: None, // Generated separately
            }
        })
        .collect();

    let total_sheets = bin_results.len();
    let overall_utilization = if total_sheets > 0 {
        bin_results.iter().map(|b| b.utilization).sum::<f64>() / total_sheets as f64
    } else {
        0.0
    };

    MultiBinResult {
        bins: bin_results,
        total_sheets,
        overall_utilization,
        unplaced_item_ids: unplaced,
    }
}
```

### Step 2: Thêm module vào mod.rs

Modify `smart-cut-quote/src-tauri/src/nesting_engine/mod.rs`:

```rust
// Thêm dòng này sau "mod terminator;"
mod multi_bin;

// Thêm re-export
pub use multi_bin::{split_strip_into_bins, MultiBinConfig, MultiBinResult, BinResult, BinPlacement};
```

### Step 3: Thêm multi-bin vào NestingInput và NestingOutput

Modify `NestingInput` trong `mod.rs`:

```rust
pub struct NestingInput {
    pub json_input: String,
    pub time_limit: Option<u64>,
    pub seed: Option<u64>,
    pub use_early_termination: Option<bool>,
    pub n_workers: Option<usize>,
    // NEW: Multi-bin configuration
    pub multi_bin: Option<MultiBinConfig>,
}
```

Modify `NestingOutput` trong `serializer.rs` (thêm field):

```rust
pub struct NestingOutput {
    // ... existing fields ...
    /// Multi-bin results (if multi_bin config was provided)
    pub multi_bin_result: Option<MultiBinResult>,
}
```

### Step 4: Tích hợp multi-bin vào run_nesting_engine()

Trong `run_nesting_engine()` (mod.rs), sau khi có `output`, thêm:

```rust
// After generating SVG, check if multi-bin splitting is needed
if let Some(ref mb_config) = input.multi_bin {
    // Extract placement data with item dimensions
    let placements_with_dims: Vec<(usize, f64, f64, f64, f64, f64)> = output.layouts
        .iter()
        .map(|p| {
            // Get item dimensions from instance (approximate from bounding box)
            let (w, h) = get_item_dimensions(&result.instance, p.item_id);
            (p.item_id as usize, p.position_x, p.position_y, p.rotation_degrees, w, h)
        })
        .collect();

    let mb_result = split_strip_into_bins(
        &placements_with_dims,
        output.strip_height,
        mb_config,
    );

    info!(
        "Multi-bin: {} sheets needed, {} items unplaced",
        mb_result.total_sheets,
        mb_result.unplaced_item_ids.len()
    );

    output.multi_bin_result = Some(mb_result);
} else {
    output.multi_bin_result = None;
}
```

### Step 5: Build và verify

Run: `cd smart-cut-quote/src-tauri && cargo build`
Expected: Build succeeds with no errors

### Step 6: Commit

```bash
git add smart-cut-quote/src-tauri/src/nesting_engine/multi_bin.rs
git add smart-cut-quote/src-tauri/src/nesting_engine/mod.rs
git add smart-cut-quote/src-tauri/src/nesting_engine/serializer.rs
git commit -m "feat: add multi-bin packing support to nesting engine"
```

---

## Task 2: Multi-Bin Frontend Integration

**Mục tiêu:** Hiển thị kết quả multi-bin trên UI, cho phép xem từng tấm vật liệu.

**Files:**
- Modify: `smart-cut-quote/src/services/nestingService.ts`
- Modify: `smart-cut-quote/src/types/quote.ts`
- Modify: `smart-cut-quote/src/stores/quoteStore.ts`
- Modify: `smart-cut-quote/src/pages/Nesting.tsx`
- Modify: `smart-cut-quote/src/pages/PartLibrary.tsx`

### Step 1: Thêm types cho multi-bin

Modify `smart-cut-quote/src/types/quote.ts`:

```typescript
// Thêm vào cuối file
export interface BinPlacement {
  itemId: number;
  x: number;
  y: number;
  rotation: number;
  originalStripX: number;
}

export interface BinResult {
  binIndex: number;
  widthUsed: number;
  height: number;
  placedItems: BinPlacement[];
  utilization: number;
  svgString?: string;
}

export interface MultiBinResult {
  bins: BinResult[];
  totalSheets: number;
  overallUtilization: number;
  unplacedItemIds: number[];
}
```

### Step 2: Cập nhật NestingOutput trong nestingService.ts

Modify `smart-cut-quote/src/services/nestingService.ts`:

```typescript
// Thêm vào NestingOutput interface
interface NestingOutput {
  // ... existing fields ...
  multi_bin_result?: {
    bins: Array<{
      bin_index: number;
      width_used: number;
      height: number;
      placed_items: Array<{
        item_id: number;
        x: number;
        y: number;
        rotation_degrees: number;
        original_strip_x: number;
      }>;
      utilization: number;
      svg_string?: string;
    }>;
    total_sheets: number;
    overall_utilization: number;
    unplaced_item_ids: number[];
  };
}
```

### Step 3: Cập nhật NestingInput để gửi multi_bin config

Modify `NestingInput` interface và `runNestingWorkflow()`:

```typescript
interface NestingInput {
  json_input: string;
  time_limit?: number;
  seed?: number;
  use_early_termination?: boolean;
  n_workers?: number;
  multi_bin?: {
    max_sheet_width: number;
    max_sheet_height: number;
    spacing: number;
  };
}
```

Trong `runNestingWorkflow()`, thêm tham số `sheetWidth` và truyền vào `nestingInput`:

```typescript
export async function runNestingWorkflow(
  files: DxfFile[],
  stripHeight: number = 6000,
  partSpacing: number = 5,
  timeLimit: number = 15,
  sheetWidth?: number // NEW: if provided, enable multi-bin
): Promise<NestingWorkflowResult> {
  // ... existing code ...

  const nestingInput: NestingInput = {
    json_input: conversionResult.jsonString,
    time_limit: timeLimit,
    use_early_termination: true,
    n_workers: 4,
    // Enable multi-bin if sheet width is specified
    multi_bin: sheetWidth ? {
      max_sheet_width: sheetWidth,
      max_sheet_height: stripHeight,
      spacing: partSpacing,
    } : undefined,
  };
  // ... rest of code ...
}
```

### Step 4: Cập nhật Nesting.tsx để hiển thị multi-bin

Thêm state cho bin navigation và hiển thị từng bin:

```typescript
// Trong Nesting component, thêm state:
const [selectedBin, setSelectedBin] = useState<number>(0);
const [sheetWidth, setSheetWidth] = useState<number | undefined>(undefined);
const [enableMultiBin, setEnableMultiBin] = useState(false);

// Thêm TextField cho sheet width:
<FormControlLabel
  control={<Switch checked={enableMultiBin} onChange={(e) => setEnableMultiBin(e.target.checked)} />}
  label="Multi-Bin Mode"
/>
{enableMultiBin && (
  <TextField
    label="Sheet Width (mm)"
    type="number"
    value={sheetWidth || 1220}
    onChange={(e) => setSheetWidth(Number(e.target.value))}
    fullWidth
    disabled={loading}
    helperText="Standard: 1220, 1500, 2440mm"
  />
)}

// Hiển thị bin navigation khi có multi-bin result:
{nestingResult?.multiBinResult && (
  <Box>
    <Typography>
      Sheets: {nestingResult.multiBinResult.totalSheets} |
      Utilization: {(nestingResult.multiBinResult.overallUtilization * 100).toFixed(1)}%
    </Typography>
    <Tabs value={selectedBin} onChange={(_, v) => setSelectedBin(v)}>
      {nestingResult.multiBinResult.bins.map((bin, i) => (
        <Tab key={i} label={`Sheet ${i + 1}`} />
      ))}
    </Tabs>
  </Box>
)}
```

### Step 5: Cập nhật material cost calculation trong PartLibrary

Trong `handleRunNestingAndCalculateCost`, khi tính material cost, dùng `totalSheets` thay vì strip area:

```typescript
// Nếu có multi-bin result
if (batch.nestingResult.data?.multiBinResult) {
  const mbResult = batch.nestingResult.data.multiBinResult;
  const sheetsNeeded = mbResult.totalSheets;
  const sheetArea = (nestingSettings.sheetWidth * nestingSettings.stripHeight) / 1_000_000; // m²

  materialCostsByType.push({
    materialGroup: batch.materialGroup,
    grade: batchMaterial.grade,
    thickness: batch.materialThickness,
    area: Math.round(sheetArea * sheetsNeeded * 100) / 100,
    sheetsNeeded: sheetsNeeded,
    costPerSheet: calculateMaterialCost(nestingSettings.sheetWidth, nestingSettings.stripHeight, batchMaterial, 1),
    totalCost: calculateMaterialCost(nestingSettings.sheetWidth, nestingSettings.stripHeight, batchMaterial, sheetsNeeded),
  });
}
```

### Step 6: Commit

```bash
git add smart-cut-quote/src/services/nestingService.ts
git add smart-cut-quote/src/types/quote.ts
git add smart-cut-quote/src/stores/quoteStore.ts
git add smart-cut-quote/src/pages/Nesting.tsx
git add smart-cut-quote/src/pages/PartLibrary.tsx
git commit -m "feat: integrate multi-bin packing results into frontend"
```

---

## Task 3: Dual-Mode Optimization (Quick/Production)

**Mục tiêu:** Cho phép chọn giữa 2 chế độ nesting: Quick (cho báo giá nhanh) và Production (tối ưu chính xác hơn cho sản xuất thực tế).

**Files:**
- Modify: `smart-cut-quote/src-tauri/src/nesting_engine/nesting.rs`
- Modify: `smart-cut-quote/src-tauri/src/nesting_engine/mod.rs`

### Step 1: Thêm OptimizationMode vào NestingConfig

Modify `smart-cut-quote/src-tauri/src/nesting_engine/nesting.rs`:

```rust
/// Optimization mode
#[derive(Debug, Clone, serde::Deserialize, Default)]
pub enum OptimizationMode {
    /// Fast optimization for quoting (15-30s, ~85% utilization)
    #[default]
    Quick,
    /// Thorough optimization for production (60-300s, ~90%+ utilization)
    Production,
}

pub struct NestingConfig {
    pub time_limit: Option<u64>,
    pub seed: Option<u64>,
    pub use_early_termination: bool,
    pub n_workers: usize,
    /// NEW: Optimization mode
    pub mode: OptimizationMode,
}
```

### Step 2: Áp dụng mode vào sparrow config

Trong `run_nesting()`, thay thế hardcoded parameters:

```rust
match config.mode {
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
        info!("[MAIN] Quick mode: reduced iterations, early termination ON");
    }
    OptimizationMode::Production => {
        // Full quality for production
        // Keep sparrow defaults (strike_limit=3, iter_no_imprv_limit=50)
        if config.use_early_termination {
            sparrow_config.expl_cfg.max_conseq_failed_attempts =
                Some(DEFAULT_MAX_CONSEQ_FAILS_EXPL);
            sparrow_config.cmpr_cfg.shrink_decay =
                ShrinkDecayStrategy::FailureBased(DEFAULT_FAIL_DECAY_RATIO_CMPR);
        }
        info!("[MAIN] Production mode: full quality optimization");
    }
}
```

### Step 3: Cập nhật NestingInput trong mod.rs

```rust
pub struct NestingInput {
    // ... existing fields ...
    /// Optimization mode: "quick" or "production"
    pub mode: Option<String>,
}

// Trong run_nesting_engine():
let mode = match input.mode.as_deref() {
    Some("production") => OptimizationMode::Production,
    _ => OptimizationMode::Quick,
};

let config = NestingConfig {
    time_limit: input.time_limit.or(Some(300)),
    seed: input.seed,
    use_early_termination: input.use_early_termination.unwrap_or(false),
    n_workers: input.n_workers.unwrap_or(1),
    mode,
};
```

### Step 4: Build và verify

Run: `cd smart-cut-quote/src-tauri && cargo build`
Expected: Build succeeds

### Step 5: Commit

```bash
git add smart-cut-quote/src-tauri/src/nesting_engine/nesting.rs
git add smart-cut-quote/src-tauri/src/nesting_engine/mod.rs
git commit -m "feat: add dual-mode optimization (quick/production)"
```

---

## Task 4: Dual-Mode Frontend UI

**Mục tiêu:** Thêm toggle Quick/Production trên UI nesting.

**Files:**
- Modify: `smart-cut-quote/src/services/nestingService.ts`
- Modify: `smart-cut-quote/src/pages/Nesting.tsx`
- Modify: `smart-cut-quote/src/pages/PartLibrary.tsx`

### Step 1: Cập nhật NestingInput trong nestingService.ts

```typescript
interface NestingInput {
  // ... existing fields ...
  mode?: 'quick' | 'production';
}
```

Thêm tham số `mode` vào `runNestingWorkflow()`:

```typescript
export async function runNestingWorkflow(
  files: DxfFile[],
  stripHeight: number = 6000,
  partSpacing: number = 5,
  timeLimit: number = 15,
  sheetWidth?: number,
  mode: 'quick' | 'production' = 'quick' // NEW
): Promise<NestingWorkflowResult> {
  // ...
  const nestingInput: NestingInput = {
    // ... existing ...
    mode: mode,
    time_limit: mode === 'production' ? Math.max(timeLimit, 60) : timeLimit,
  };
}
```

### Step 2: Thêm toggle vào Nesting.tsx

```typescript
const [nestingMode, setNestingMode] = useState<'quick' | 'production'>('quick');

// Trong JSX, thêm sau Time Limit TextField:
<FormControl fullWidth>
  <InputLabel>Optimization Mode</InputLabel>
  <Select
    value={nestingMode}
    onChange={(e) => setNestingMode(e.target.value as 'quick' | 'production')}
    disabled={loading}
  >
    <MenuItem value="quick">Quick (Báo giá nhanh, ~85% utilization)</MenuItem>
    <MenuItem value="production">Production (Tối ưu cao, ~90%+ utilization)</MenuItem>
  </Select>
</FormControl>

// Truyền mode vào handleStartNesting:
const result = await runNestingWorkflow(files, stripHeight, partSpacing, timeLimit, undefined, nestingMode);
```

### Step 3: PartLibrary mặc định dùng mode 'quick'

Trong `handleRunNestingAndCalculateCost`, truyền mode='quick':

```typescript
const nestingResult = await runNestingWorkflow(
  batchInfo.files,
  nestingSettings.stripHeight,
  nestingSettings.partSpacing,
  15, // quick time limit
  undefined,
  'quick'
);
```

### Step 4: Commit

```bash
git add smart-cut-quote/src/services/nestingService.ts
git add smart-cut-quote/src/pages/Nesting.tsx
git add smart-cut-quote/src/pages/PartLibrary.tsx
git commit -m "feat: add quick/production mode toggle in nesting UI"
```

---

## Task 5: WASM Port - Hoàn thiện lib.rs

**Mục tiêu:** Thay thế mock implementations trong `wasm/src/lib.rs` bằng code thật, kết nối với `nesting.rs` đã implement.

**Files:**
- Modify: `wasm/src/lib.rs`
- Modify: `wasm/Cargo.toml` (nếu cần)

### Step 1: Cập nhật lib.rs - loại bỏ mock, kết nối nesting.rs

```rust
use wasm_bindgen::prelude::*;

pub mod nesting;

#[wasm_bindgen(start)]
pub fn init() {
    console_error_panic_hook::set_once();
}

/// Test function
#[wasm_bindgen]
pub fn greet(name: &str) -> String {
    format!("Hello, {}! SmartCut WASM is ready.", name)
}

/// Run nesting optimization (delegates to nesting module)
///
/// # Arguments
/// * `json_input` - ExtSPInstance JSON (sparrow format)
/// * `config_json` - NestingConfig JSON
///
/// # Returns
/// JSON string with NestingResult
#[wasm_bindgen]
pub fn run_nesting(json_input: &str, config_json: &str) -> Result<JsValue, JsValue> {
    let result_json = nesting::run_nesting_wasm(json_input, config_json)?;

    // Parse JSON string to JsValue for better JS interop
    let result: serde_json::Value = serde_json::from_str(&result_json)
        .map_err(|e| JsValue::from_str(&format!("Failed to parse result: {}", e)))?;

    serde_wasm_bindgen::to_value(&result)
        .map_err(|e| JsValue::from_str(&format!("Failed to convert: {}", e)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_greet() {
        let result = greet("World");
        assert!(result.contains("Hello"));
    }
}
```

### Step 2: Build WASM

Run: `cd wasm && wasm-pack build --target web --release`
Expected: Build succeeds, output in `wasm/pkg/`

### Step 3: Copy output to web app

Run: `cp -r wasm/pkg/* web/public/wasm/`

### Step 4: Commit

```bash
git add wasm/src/lib.rs
git commit -m "feat: connect WASM lib.rs to real nesting engine"
```

---

## Task 6: WASM Port - Web App Integration

**Mục tiêu:** Tích hợp WASM nesting engine vào Next.js web app, thay thế mock.

**Files:**
- Modify: `web/src/lib/wasm/index.ts` (hoặc tạo mới nếu chưa có)
- Modify: `web/src/app/api/` routes liên quan đến nesting
- Modify: `web/next.config.js` (WASM support)

### Step 1: Tạo WASM loader service

```typescript
// web/src/lib/wasm/nestingWasm.ts

let wasmModule: any = null;
let initialized = false;

export async function initWasm(): Promise<void> {
  if (initialized) return;

  const wasm = await import('/wasm/smart_cut_wasm.js');
  await wasm.default(); // Initialize WASM
  wasmModule = wasm;
  initialized = true;
  console.log('WASM nesting engine initialized');
}

export async function runNestingWasm(
  jsonInput: string,
  config: {
    timeLimit?: number;
    seed?: number;
    useEarlyTermination?: boolean;
  } = {}
): Promise<{
  svg: string;
  utilization: number;
  stripWidth: number;
  stripHeight: number;
  placements: Array<{ item_id: number; x: number; y: number; rotation: number }>;
  computationTimeSecs: number;
}> {
  await initWasm();

  const configJson = JSON.stringify({
    time_limit: config.timeLimit || 30,
    seed: config.seed || null,
    use_early_termination: config.useEarlyTermination ?? true,
    n_workers: 1, // WASM is single-threaded
  });

  const result = wasmModule.run_nesting(jsonInput, configJson);
  return result;
}
```

### Step 2: Cập nhật quote flow để dùng WASM nesting

Trong web app's quote processing page, gọi `runNestingWasm()` thay vì API call.

### Step 3: Build và test

Run: `cd web && npm run build`
Expected: Build succeeds

### Step 4: Commit

```bash
git add web/src/lib/wasm/nestingWasm.ts
git add web/public/wasm/
git commit -m "feat: integrate real WASM nesting engine into web app"
```

---

## Task 7: Edit Cost Window - Backend & Service

**Mục tiêu:** Tạo service cho Edit Cost với khả năng điều chỉnh từng thành phần chi phí và hiển thị lợi nhuận ước tính live.

**Files:**
- Create: `smart-cut-quote/src/services/editCostService.ts`
- Modify: `smart-cut-quote/src/types/quote.ts`

### Step 1: Thêm types cho Edit Cost

Modify `smart-cut-quote/src/types/quote.ts`:

```typescript
// Thêm vào cuối file

export interface CostLineItem {
  id: string;
  label: string;
  category: 'material' | 'cutting' | 'piercing' | 'operation' | 'setup' | 'custom';
  baseCost: number;        // Chi phí gốc (tính toán tự động)
  adjustedCost: number;    // Chi phí sau điều chỉnh
  markup: number;          // Markup % cho line item này
  isEditable: boolean;
}

export interface CostGroupSummary {
  groupKey: string;         // VD: "Stainless Steel-304-3mm"
  materialGroup: string;
  grade: string;
  thickness: number;
  items: CostLineItem[];
  subtotal: number;
  materialCost: number;
  fabricationCost: number;
}

export interface EditCostState {
  groups: CostGroupSummary[];
  totalCost: number;
  totalMaterialCost: number;
  totalFabricationCost: number;
  estimatedProfit: number;
  profitMargin: number;      // % profit
  overallMarkup: number;     // % markup applied
}
```

### Step 2: Tạo editCostService.ts

```typescript
// smart-cut-quote/src/services/editCostService.ts

import { DxfFile, CostGroupSummary, CostLineItem, EditCostState, MaterialCostByType } from '../types/quote';
import { getSettings } from './pricingServiceV2';

/**
 * Build Edit Cost state from current quote data
 */
export async function buildEditCostState(
  files: DxfFile[],
  materialCostsByType: MaterialCostByType[]
): Promise<EditCostState> {
  const settings = await getSettings();

  // Group files by material
  const groupMap = new Map<string, DxfFile[]>();

  for (const file of files) {
    const key = `${file.materialGroup || 'Unknown'}-${file.materialGrade || ''}-${file.materialThickness || 0}mm`;
    if (!groupMap.has(key)) {
      groupMap.set(key, []);
    }
    groupMap.get(key)!.push(file);
  }

  const groups: CostGroupSummary[] = [];
  let totalMaterialCost = 0;
  let totalFabricationCost = 0;

  for (const [groupKey, groupFiles] of groupMap) {
    const items: CostLineItem[] = [];
    let groupFabCost = 0;

    // Add fabrication cost items for each file
    for (const file of groupFiles) {
      items.push({
        id: `fab-${file.id}`,
        label: `${file.name} (x${file.quantity})`,
        category: 'cutting',
        baseCost: file.totalFabricationCost || 0,
        adjustedCost: file.totalFabricationCost || 0,
        markup: 0,
        isEditable: true,
      });
      groupFabCost += file.totalFabricationCost || 0;
    }

    // Find material cost for this group
    const matCost = materialCostsByType.find(
      (m) => m.materialGroup === groupFiles[0].materialGroup && m.thickness === groupFiles[0].materialThickness
    );

    const materialCost = matCost?.totalCost || 0;

    items.unshift({
      id: `mat-${groupKey}`,
      label: `Material: ${groupKey}${matCost ? ` (${matCost.area}m²)` : ''}`,
      category: 'material',
      baseCost: materialCost,
      adjustedCost: materialCost,
      markup: settings.default_material_markup || 0,
      isEditable: true,
    });

    totalMaterialCost += materialCost;
    totalFabricationCost += groupFabCost;

    groups.push({
      groupKey,
      materialGroup: groupFiles[0].materialGroup || 'Unknown',
      grade: groupFiles[0].materialGrade || '',
      thickness: groupFiles[0].materialThickness || 0,
      items,
      subtotal: materialCost + groupFabCost,
      materialCost,
      fabricationCost: groupFabCost,
    });
  }

  const totalCost = totalMaterialCost + totalFabricationCost;
  const estimatedProfit = totalCost * (settings.default_price_markup / 100);

  return {
    groups,
    totalCost,
    totalMaterialCost,
    totalFabricationCost,
    estimatedProfit,
    profitMargin: totalCost > 0 ? (estimatedProfit / totalCost) * 100 : 0,
    overallMarkup: settings.default_price_markup,
  };
}

/**
 * Recalculate totals after user edits a cost line item
 */
export function recalculateEditCost(state: EditCostState): EditCostState {
  let totalMaterialCost = 0;
  let totalFabricationCost = 0;

  for (const group of state.groups) {
    let groupMat = 0;
    let groupFab = 0;

    for (const item of group.items) {
      const adjusted = item.baseCost * (1 + item.markup / 100);
      item.adjustedCost = Math.round(adjusted * 100) / 100;

      if (item.category === 'material') {
        groupMat += item.adjustedCost;
      } else {
        groupFab += item.adjustedCost;
      }
    }

    group.materialCost = groupMat;
    group.fabricationCost = groupFab;
    group.subtotal = groupMat + groupFab;

    totalMaterialCost += groupMat;
    totalFabricationCost += groupFab;
  }

  const totalCost = totalMaterialCost + totalFabricationCost;
  const markupAmount = totalCost * (state.overallMarkup / 100);
  const sellingPrice = totalCost + markupAmount;
  const estimatedProfit = markupAmount;

  return {
    ...state,
    totalCost,
    totalMaterialCost,
    totalFabricationCost,
    estimatedProfit,
    profitMargin: sellingPrice > 0 ? (estimatedProfit / sellingPrice) * 100 : 0,
  };
}
```

### Step 3: Commit

```bash
git add smart-cut-quote/src/services/editCostService.ts
git add smart-cut-quote/src/types/quote.ts
git commit -m "feat: add edit cost service with profit calculation"
```

---

## Task 8: Edit Cost Window - UI Component

**Mục tiêu:** Tạo Edit Cost dialog/panel cho phép xem và chỉnh sửa từng thành phần chi phí, hiển thị lợi nhuận ước tính live.

**Files:**
- Create: `smart-cut-quote/src/components/EditCost/EditCostPanel.tsx`
- Modify: `smart-cut-quote/src/pages/PartLibrary.tsx` (thêm nút mở Edit Cost)
- Modify: `smart-cut-quote/src/pages/Summary.tsx` (thêm nút mở Edit Cost)

### Step 1: Tạo EditCostPanel component

```typescript
// smart-cut-quote/src/components/EditCost/EditCostPanel.tsx

import { useState, useEffect, useCallback } from 'react';
import {
  Box, Paper, Typography, TextField, Accordion, AccordionSummary,
  AccordionDetails, Chip, Divider, Slider, IconButton, Tooltip,
  Dialog, DialogTitle, DialogContent, DialogActions, Button,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import { useQuoteStore } from '../../stores/quoteStore';
import {
  buildEditCostState,
  recalculateEditCost,
} from '../../services/editCostService';
import { EditCostState, CostLineItem } from '../../types/quote';
import { formatCurrency } from '../../lib/formatCurrency';

interface EditCostPanelProps {
  open: boolean;
  onClose: () => void;
}

export default function EditCostPanel({ open, onClose }: EditCostPanelProps) {
  const files = useQuoteStore((s) => s.files);
  const materialCostsByType = useQuoteStore((s) => s.materialCostsByType);
  const [editState, setEditState] = useState<EditCostState | null>(null);

  // Build initial state
  useEffect(() => {
    if (open && files.length > 0) {
      buildEditCostState(files, materialCostsByType).then(setEditState);
    }
  }, [open, files, materialCostsByType]);

  // Handle markup change on a line item
  const handleItemMarkupChange = useCallback((itemId: string, newMarkup: number) => {
    if (!editState) return;

    const newState = { ...editState };
    for (const group of newState.groups) {
      const item = group.items.find((i) => i.id === itemId);
      if (item) {
        item.markup = newMarkup;
        break;
      }
    }

    setEditState(recalculateEditCost(newState));
  }, [editState]);

  // Handle overall markup change
  const handleOverallMarkupChange = useCallback((newMarkup: number) => {
    if (!editState) return;
    const updated = { ...editState, overallMarkup: newMarkup };
    setEditState(recalculateEditCost(updated));
  }, [editState]);

  if (!editState) return null;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>
        Edit Cost Breakdown
        {/* Profit indicator */}
        <Chip
          icon={<TrendingUpIcon />}
          label={`Est. Profit: ${formatCurrency(editState.estimatedProfit)} (${editState.profitMargin.toFixed(1)}%)`}
          color={editState.profitMargin > 15 ? 'success' : editState.profitMargin > 5 ? 'warning' : 'error'}
          sx={{ ml: 2 }}
        />
      </DialogTitle>
      <DialogContent>
        {/* Overall markup slider */}
        <Box sx={{ mb: 3 }}>
          <Typography gutterBottom>
            Overall Price Markup: {editState.overallMarkup}%
          </Typography>
          <Slider
            value={editState.overallMarkup}
            onChange={(_, v) => handleOverallMarkupChange(v as number)}
            min={0}
            max={100}
            valueLabelDisplay="auto"
          />
        </Box>

        <Divider sx={{ mb: 2 }} />

        {/* Cost groups */}
        {editState.groups.map((group) => (
          <Accordion key={group.groupKey} defaultExpanded>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', width: '100%', mr: 2 }}>
                <Typography fontWeight="bold">
                  {group.materialGroup} {group.grade} {group.thickness}mm
                </Typography>
                <Typography color="primary">
                  {formatCurrency(group.subtotal)}
                </Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails>
              {group.items.map((item) => (
                <Box key={item.id} sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 1 }}>
                  <Chip
                    label={item.category}
                    size="small"
                    color={item.category === 'material' ? 'info' : 'default'}
                  />
                  <Typography sx={{ flex: 1 }} variant="body2">
                    {item.label}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Base: {formatCurrency(item.baseCost)}
                  </Typography>
                  {item.isEditable && (
                    <TextField
                      label="Markup %"
                      type="number"
                      size="small"
                      value={item.markup}
                      onChange={(e) => handleItemMarkupChange(item.id, Number(e.target.value))}
                      sx={{ width: 100 }}
                    />
                  )}
                  <Typography variant="body2" fontWeight="bold">
                    {formatCurrency(item.adjustedCost)}
                  </Typography>
                </Box>
              ))}
            </AccordionDetails>
          </Accordion>
        ))}

        <Divider sx={{ my: 2 }} />

        {/* Summary */}
        <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
          <Typography>Material Total:</Typography>
          <Typography>{formatCurrency(editState.totalMaterialCost)}</Typography>
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
          <Typography>Fabrication Total:</Typography>
          <Typography>{formatCurrency(editState.totalFabricationCost)}</Typography>
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 1 }}>
          <Typography fontWeight="bold" variant="h6">Total Cost:</Typography>
          <Typography fontWeight="bold" variant="h6" color="primary">
            {formatCurrency(editState.totalCost)}
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', bgcolor: 'success.light', p: 1, borderRadius: 1, mt: 1 }}>
          <Typography fontWeight="bold">Estimated Profit:</Typography>
          <Typography fontWeight="bold" color="success.dark">
            {formatCurrency(editState.estimatedProfit)} ({editState.profitMargin.toFixed(1)}%)
          </Typography>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
        <Button variant="contained" onClick={onClose}>Apply Changes</Button>
      </DialogActions>
    </Dialog>
  );
}
```

### Step 2: Thêm nút Edit Cost vào PartLibrary và Summary

Trong `PartLibrary.tsx`, thêm state và nút:

```typescript
const [showEditCost, setShowEditCost] = useState(false);

// Thêm nút bên cạnh "Run Nesting & Calculate Cost":
<Button
  variant="outlined"
  onClick={() => setShowEditCost(true)}
  disabled={!calculationSuccess && files.every(f => !f.totalFabricationCost)}
>
  Edit Cost
</Button>

// Thêm component:
<EditCostPanel open={showEditCost} onClose={() => setShowEditCost(false)} />
```

Tương tự trong `Summary.tsx`.

### Step 3: Commit

```bash
git add smart-cut-quote/src/components/EditCost/EditCostPanel.tsx
git add smart-cut-quote/src/pages/PartLibrary.tsx
git add smart-cut-quote/src/pages/Summary.tsx
git commit -m "feat: add Edit Cost panel with live profit estimation"
```

---

## Thứ tự thực hiện đề xuất

```
Week 1:  Task 1 (Multi-Bin Rust)  +  Task 3 (Dual-Mode Rust)   ← Song song, cùng Rust backend
Week 2:  Task 2 (Multi-Bin UI)    +  Task 4 (Dual-Mode UI)     ← Song song, cùng frontend
Week 3:  Task 7 (Edit Cost Svc)   +  Task 8 (Edit Cost UI)     ← Tuần tự
Week 4:  Task 5 (WASM lib.rs)     +  Task 6 (WASM Web)         ← Tuần tự
```

**Tổng ước tính: 4 tuần cho toàn bộ 8 tasks.**

---

## Kiểm tra sau khi hoàn thành

- [ ] Multi-bin: Upload nhiều chi tiết → nesting → hiển thị nhiều tấm + số tấm cần thiết
- [ ] Dual-mode: Chuyển Quick ↔ Production → thấy sự khác biệt utilization %
- [ ] Edit Cost: Điều chỉnh markup → profit cập nhật live
- [ ] WASM: Web app tại localhost:3000 chạy nesting thật (không mock)
- [ ] Material cost tính chính xác theo số tấm thực tế (multi-bin)
- [ ] PDF export hiển thị đúng số tấm và chi phí vật liệu
