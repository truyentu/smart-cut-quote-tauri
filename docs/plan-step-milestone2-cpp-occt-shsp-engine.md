# STEP Sheet Metal Unfolding — Milestone 2 (C++20 `OCCT` + `Clipper2` `SHSP` Engine: Native Sidecar `.exe`, Lazy WASM Worker & Benchmark Suite) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use brand-dev-kit:subagent-driven-development (recommended) or brand-dev-kit:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the unified C++20 9-stage `SmartCut Hybrid Sheet-Metal Pipeline (SHSP)` geometric unfolding engine on top of `OpenCASCADE (OCCT)` + `Clipper2`, compile it dual-target to a standalone Windows x64 CLI sidecar (`binaries/smartcut-step-unfold.exe`, strict `LGPL-2.1` process IPC isolation) and a lazy-loaded WebAssembly worker (`smart-cut-quote/public/wasm/smart_cut_step_wasm.wasm` + `stepUnfold.worker.ts` protected behind `__Host-sc_gate` in `edgeShield.ts`), wire both into `PlatformAdapter` (`TauriPlatform.ts` & `WebComputeService.ts`) matching `StepUnfoldRequest` / `StepUnfoldManifest`, and verify `<= 0.15 mm` dimensional accuracy across `30°, 45°, 90°, 135°` and all workshop edge cases (`Multi-level Assembly`, `Multi-body Compound`, `Mirrored L/R`, `Sharp R_i = 0`, `Countersink min D`, `Hem 180°`, `Louver/Bead`, `Conical Bend`, `Cutout Across Bend`, `Closed Box Auto-Rip`).

**Architecture:** One shared headless C++20 library (`step-unfold-engine/`) implements all 9 `SHSP` stages using exact B-Rep topology/geometry (`STEPControl_Reader` + `StepData_StepModel` `NAUO` assembly graph + `ShapeUpgrade_UnifySameDomain` + `BRepBuilderAPI_Sewing` + `BRepGProp` + `math_Jacobi` + `IntCurvesFace_ShapeIntersector` + `BRepMesh_IncrementalMesh`) paired with `Clipper2` (`10 nm` integer Boolean scaling `10^5`) for 2D polygon assembly, countersink `min D` intersection, and spanning-tree 2D overlap checks. On Desktop Tauri, `src-tauri/src/commands/step_unfold.rs` invokes `binaries/smartcut-step-unfold.exe` as an isolated OS subprocess over JSON/temp-directory IPC (`LGPL-2.1` compliant). On Web SaaS, `step-unfold-wasm/` links the exact same C++20 `shsp_core` static library into `wasm32-unknown-unknown` via `wasm-bindgen` (`smart_cut_step_wasm.wasm` + `smart_cut_step_wasm.js`), loaded lazily inside `stepUnfold.worker.ts` with `credentials: 'same-origin'` and IndexedDB caching behind `edgeShield.ts`.

**Tech Stack:** C++20 (`MSVC 19.44+` for Windows x64, `wasi-sdk-33 clang++` `-fwasm-exceptions` for `wasm32`), `OpenCASCADE` (`TKernel`, `TKMath`, `TKG2d`, `TKG3d`, `TKGeomBase`, `TKBRep`, `TKGeomAlgo`, `TKTopAlgo`, `TKPrim`, `TKBO`, `TKBool`, `TKShHealing`, `TKMesh`, `TKOffset`, `TKFillet`, `TKFeat`, `TKXSBase`, `TKDE`, `TKDECascade`, `TKDESTEP`), `Clipper2 v2.0.1` (`BSL-1.0`), `nlohmann/json v3.11.3` (`MIT`), Rust `1.100` (`Tauri v2` + `wasm-bindgen`), TypeScript `5.8`, Vitest `4`.

**Spec & Research References:**
- [`docs/spec-step-sheet-metal-unfolding.md`](./spec-step-sheet-metal-unfolding.md) (Sections 2.2, 3, 5.1, 6 — Milestone 2)
- [`docs/research-step-unfolding-deep-synthesis.md`](./research-step-unfolding-deep-synthesis.md) (Sections 1–6)
- [`packages/core/src/types/stepUnfold.ts`](../packages/core/src/types/stepUnfold.ts) & [`packages/core/src/services/bendCompensationService.ts`](../packages/core/src/services/bendCompensationService.ts)

---

## File Structure & Responsibility Map

### Created Files
- `step-unfold-engine/CMakeLists.txt` — CMake build definition for `shsp_core` (static C++20 library), `smartcut-step-unfold` (`binaries/smartcut-step-unfold.exe` CLI sidecar), and `shsp_engine_tests` (native C++20 automated benchmark & edge-case test runner).
- `step-unfold-engine/LICENSE_LGPL_21.txt` & `step-unfold-engine/OCCT_LGPL_EXCEPTION.txt` — Official OpenCASCADE LGPL-2.1 + OCCT Exception license texts distributed alongside the sidecar source and binary.
- `step-unfold-engine/third_party/clipper2/` — Embedded `Clipper2Lib` (`BSL-1.0`) headers & sources for exact 2D Boolean intersection, union, offsetting, and area overlap checks.
- `step-unfold-engine/third_party/nlohmann/json.hpp` — Single-header JSON serializer/deserializer (`MIT`) matching `StepUnfoldRequest` and `StepUnfoldManifest`.
- `step-unfold-engine/include/shsp_types.hpp` — Core C++20 data structures mirroring `StepUnfoldRequest`, `StepUnfoldManifest`, `StepExtractedPartItem`, `SheetMetalPartMeta`, `BendLineGroupMeta`, `StepDfmWarning`, 2D primitives (`Line/Arc/Circle/ClosedLoop`), and in-memory output file bundle (`StepUnfoldMemoryBundle`).
- `step-unfold-engine/include/shsp_pipeline.hpp` — Public C++20 & `extern "C"` entrypoints (`runShspPipelineFromMemory`, `runShspPipelineFromFile`, `shsp_unfold_memory_json`).
- `step-unfold-engine/src/stage1_xde_assembly.cpp` — Stage 1: `STEPControl_Reader` (`DESTEP_Parameters`), unit detection & `mm` scaling (`UnitsMethods`), `StepData_StepModel` `NAUO` (`StepRepr_NextAssemblyUsageOccurrence` / `StepBasic_Product`) name & hierarchy extraction, recursive `TopoDS_Compound` / `CompSolid` expansion (materializing mirrored `gp_Trsf::IsNegative()` transforms via `BRepBuilderAPI_Transform`), and `BRepBuilderAPI_Sewing(0.05)` + `ShapeFix_Shape` for open shells.
- `step-unfold-engine/src/stage2_dedup_chirality.cpp` — Stage 2: `ShapeUpgrade_UnifySameDomain` (`Combine face splits`), rotation-invariant `(V, A, λ_1, λ_2, λ_3)` relative tolerance clustering (`<= 1.5e-4`), normalized third-moment handedness pseudo-scalar `C`, and 4+4 PCA `SO(3)` vs `O(3) \ SO(3)` verification separating identical BOM occurrences from linked `left` / `right` mirror pairs (`MIRROR_PAIR_OPPOSITE_BEND_HANDEDNESS`).
- `step-unfold-engine/src/stage3_dual_skin_aag.cpp` — Stage 3: Dual-skin `Attributed Adjacency Graph (AAG)`, dihedral angle classification (`Concave`, `Convex`, `Smooth_G1`, `Razor_180`), `IntCurvesFace_ShapeIntersector` ray-cast thickness `t` (`[0.3, 25.0] mm`), Gaussian curvature check (`BRepLProp_SLProps` for `freeform_non_developable`), closed hollow profile topological check (`closed_tube_or_profile` vs 5-sided welded sheet box), and hardware/CNC solid rejection (`solid_or_hardware`).
- `step-unfold-engine/src/compensation_math.cpp` — Sign-safe Vietnamese shop bend compensation (`R_{n,shop} >= 0.1t`, `BA_shop(θ) > 0`, `Δ_{trim/side}(θ)`), `DIN 6935` `k`-factor formula, press-brake air-bending tonnage, and mass calculator matching `bendCompensationService.ts` & `bendingPricingService.ts`.
- `step-unfold-engine/src/stage4_7_unfold.cpp` — Stages 4, 5, 6, 7: Countersink/Counterbore `Inner boundary inclusion` with `Clipper2::Intersect` (`min D` on `Layer 0` + outer cone on `COUNTERSINK_MARK` + `lockMirrorInNesting`), `CWEF / CBEF` forming feature classification (`Bead/Dimple` suppressed to `FORMING_MARK`; `Louver` slit on `Layer 0`), `Virtual Bend` synthesis for sharp bends `R_i = 0` (both `R_o = t` and mitered `R_o = 0` normalized to `R_CAD = 0` tangent line), `Hem 180°` node extraction (`BD_hem = 1.6 * t`, `strokesCount = 2`), analytical `Conical Bend` (`STEP_CONE`) unrolling, `Unfolding Spanning Tree` with `Clipper2` 2D overlap check (`Area(P_i ∩ P_j) < 2e-2 mm²`) + minimum weld-seam length `Auto-Rip` (`AUTO_RIPPED_CLOSED_CORNER`), cylindrical UV cutout unrolling, and collinear/coaxial bend grouping (`BendLineGroupMeta`).
- `step-unfold-engine/src/stage8_obb_dfm.cpp` — Stage 8: Convex Hull + `Rotating Calipers Minimum OBB` orientation (with `hasDirectionalSurface` grain lock), minimum flange length check (`< 0.5V + 2t`), joggle offset die check, hole-near-bend distortion check (`< 1.5t + R_{i,actual}`), and 2.5D Duflou Limited Flange Extension Foil backward unbending collision check (`POTENTIAL_PRESS_BRAKE_COLLISION`).
- `step-unfold-engine/src/stage9_exporters.cpp` — Stage 9: `AC1021` UTF-8 CypCut multi-layer DXF writer (`annotated.dxf` with layers `0`, `BEND_UP`, `BEND_DOWN`, `BEND_NOTE`, `COUNTERSINK_MARK`, `FORMING_MARK` & `clean_cut.dxf` with `Layer 0` only), binary glTF 2.0 `.glb` mesh writer (`BRepMesh_IncrementalMesh` with face group materials for bend/seam highlighting), `180x180` shaded isometric SVG `isometricThumbDataUrl` generator, and `StepUnfoldManifest` JSON serializer.
- `step-unfold-engine/src/cli_main.cpp` — Standalone CLI sidecar entrypoint (`smartcut-step-unfold.exe --request <req.json> --output-dir <dir>` and `--self-test`).
- `step-unfold-engine/tests/shsp_benchmark_tests.cpp` — Parametric OCCT 3D CAD solid & STEP Assembly generator (`STEPControl_Writer` + `StepRepr_NextAssemblyUsageOccurrence`) testing all 12 benchmark & edge-case scenarios (`30°, 45°, 90°, 135°` accuracy `<= 0.15 mm`, multi-level NAUO assembly with hardware + tubes + L/R mirrors, multi-body compound, `R_i = 0` both variants, countersink `min D`, hem `180°`, bead & louver `CWEF/CBEF`, conical bend, cutout across bend, 5-sided closed box auto-rip, deep narrow U-channel press-brake collision, inch-unit STEP scaling).
- `step-unfold-wasm/Cargo.toml`, `step-unfold-wasm/build.rs`, `step-unfold-wasm/src/lib.rs`, `step-unfold-wasm/src/wasi_stub.rs`, `step-unfold-wasm/build-wasm.ps1` — Rust `cdylib` (`wasm-bindgen`) wrapper linking `step-unfold-engine` C++20 sources + `occt-wasm32` static archives into `smart-cut-quote/public/wasm/smart_cut_step_wasm.wasm` and `smart-cut-quote/public/wasm/smart_cut_step_wasm.js`.
- `smart-cut-quote/src/-tauri/src/commands/step_unfold.rs` (exact path: `smart-cut-quote/src-tauri/src/commands/step_unfold.rs`) — Tauri IPC commands `is_step_unfold_available` and `unfold_step_assembly`, validating local non-UNC `.step`/`.stp` paths, enforcing active license guard, running `binaries/smartcut-step-unfold.exe` with `CREATE_NO_WINDOW` + timeout + output size bounds, and cleaning stale `scq-step-*` temp dirs.
- `smart-cut-quote/src/platform/web/worker/stepUnfold.worker.ts` — Dedicated lazy Web Worker fetching `/wasm/smart_cut_step_wasm.js` + `/wasm/smart_cut_step_wasm.wasm` (`credentials: 'same-origin'`, IndexedDB WASM byte cache `smartcut_step_wasm_cache_v1`) and running `unfold_step_bytes_wasm`.
- `smart-cut-quote/src/__tests__/milestone2StepUnfoldEngine.test.ts` — End-to-end Vitest suite testing: (1) Real native `binaries/smartcut-step-unfold.exe` CLI IPC; (2) Real `public/wasm/smart_cut_step_wasm.wasm` via `WebComputeService.unfoldStepAssembly` + `WebFileService` VFS persistence + 80 MB Web guard; (3) `TauriPlatform` compute contract parity; (4) `edgeShield.ts` `__Host-sc_gate` protection for `/wasm/smart_cut_step_wasm.wasm` & `.js`; (5) Round-trip parsing of unfolded `.dxf` files through `@smart-cut/core`'s `analyzeDxfContentForParts` confirming 100% closed `Layer 0` contours, `min D` countersink holes, accurate `effectiveBendStrokes`, and `<= 0.15 mm` flat dimensions across `30°, 45°, 90°, 135°`.

### Modified Files
- `packages/core/src/services/duplicateDetectionService.ts` — Add `findDuplicatePartsByGeometryHash` supporting `(canonicalGeometryHash, chirality)` alongside filename lookup.
- `smart-cut-quote/src/platform/types.ts` — Add `isStepUnfoldAvailable(): Promise<boolean>` and `unfoldStepAssembly(request: StepUnfoldRequest): Promise<StepUnfoldManifest>` to `IComputeService`.
- `smart-cut-quote/src/platform/tauri/TauriPlatform.ts` — Implement `isStepUnfoldAvailable` and `unfoldStepAssembly` on `tauriCompute`.
- `smart-cut-quote/src/platform/web/WebComputeService.ts` — Implement `isStepUnfoldAvailable`, `unfoldStepAssembly` (enforcing `<= 80 MB` Web limit, delegating to lazy `stepUnfold.worker.ts` in browser or direct WASM loader in Vitest/Node, and persisting generated `.dxf` & `.glb` artifacts into `WebFileService` VFS), and worker cleanup.
- `smart-cut-quote/src-tauri/src/commands/mod.rs` & `smart-cut-quote/src-tauri/src/lib.rs` & `smart-cut-quote/src-tauri/tauri.conf.json` — Register `step_unfold` Tauri commands, startup `scq-step-*` temp cleanup, and bundle resource mapping for `smartcut-step-unfold.exe`.
- `smart-cut-quote/src/platform/__tests__/webAntiCloneShield.test.ts` — Add explicit assertions covering `/wasm/smart_cut_step_wasm.wasm` and `/wasm/smart_cut_step_wasm.js` behind `__Host-sc_gate`.
- `docs/PROJECT_STATUS.md` — Record Milestone 2 completion, benchmark metrics, binary sizes, and verification results.

---

## Task 1: Third-Party Dependencies (`Clipper2` + `nlohmann/json` + LGPL Notices) & Core `SHSP` Types

**Files:**
- Create: `step-unfold-engine/LICENSE_LGPL_21.txt`
- Create: `step-unfold-engine/OCCT_LGPL_EXCEPTION.txt`
- Create: `step-unfold-engine/third_party/clipper2/...`
- Create: `step-unfold-engine/third_party/nlohmann/json.hpp`
- Create: `step-unfold-engine/include/shsp_types.hpp`
- Create: `step-unfold-engine/include/shsp_pipeline.hpp`

- [x] **Step 1: Fetch `Clipper2 v2.0.1` (`CPP/Clipper2Lib`), `nlohmann/json v3.11.3`, and copy OCCT LGPL-2.1 license files**

Run a deterministic Python script to populate `step-unfold-engine/third_party/clipper2/`, `step-unfold-engine/third_party/nlohmann/json.hpp`, `step-unfold-engine/LICENSE_LGPL_21.txt`, and `binaries/LICENSE_LGPL_21.txt` + `binaries/OCCT_LGPL_EXCEPTION.txt`.

- [x] **Step 2: Define `shsp_types.hpp` and `shsp_pipeline.hpp` matching `StepUnfoldRequest` & `StepUnfoldManifest` 1-to-1**

```cpp
// step-unfold-engine/include/shsp_pipeline.hpp
#pragma once
#include "shsp_types.hpp"
#include <cstdint>
#include <string>

namespace shsp {

StepUnfoldMemoryBundle runShspPipelineFromMemory(
    const uint8_t* stepBytes,
    size_t stepLen,
    const StepUnfoldRequestDto& request);

StepUnfoldManifestDto runShspPipelineToDirectory(
    const StepUnfoldRequestDto& request,
    const std::string& outputDir);

} // namespace shsp

extern "C" {
// Returns heap-allocated UTF-8 JSON containing { ok, manifest, files: [{ name, encoding, data }] }.
// Caller frees returned pointer with shsp_free_string().
char* shsp_unfold_memory_json(
    const uint8_t* step_bytes,
    size_t step_len,
    const char* request_json_utf8);

void shsp_free_string(char* ptr);
}
```

---

## Task 2: Stages 1–3 (`XDE/NAUO` Assembly Reader, `UnifySameDomain` + Chirality `C`, `Dual-Skin AAG`)

**Files:**
- Create: `step-unfold-engine/src/stage1_xde_assembly.cpp`
- Create: `step-unfold-engine/src/stage2_dedup_chirality.cpp`
- Create: `step-unfold-engine/src/stage3_dual_skin_aag.cpp`

- [x] **Step 1: Implement Stage 1 (`stage1_xde_assembly.cpp`)**
  - Configure `DESTEP_Parameters` (`ReadProductMode = true`, `ReadAssemblyLevel = ReadMode_AssemblyLevel_All`, `ReadRelationship = true`, `ReadName = true`, `ReadSubshapeNames = true`).
  - Detect input STEP unit via `FileUnits` + `UnitsMethods::LengthUnitFromString` -> `unitScaleToMm`, then call `UnitsMethods::SetCasCadeLengthUnit(1.0, UnitsMethods_LengthUnit_Millimeter)` and `reader.SetSystemLengthUnit(1.0)` prior to `TransferRoots()`.
  - Traverse `StepData_StepModel` (`StepRepr_NextAssemblyUsageOccurrence`, `StepBasic_ProductDefinition`, `StepRepr_RepresentationItem`) via `XSControl_TransferReader::TransientProcess()` to bind STEP product/occurrence names to `TopoDS_Shape` prototypes.
  - Recursively expand `TopAbs_COMPOUND` and `TopAbs_COMPSOLID` down to leaf `TopAbs_SOLID` and `TopAbs_SHELL` instances, materializing mirrored transforms (`gp_Trsf::IsNegative()`) with `BRepBuilderAPI_Transform(shape, trsf, true)` and sewing open shells (`<= 0.05 mm` gap) via `BRepBuilderAPI_Sewing` + `ShapeFix_Shape`.

- [x] **Step 2: Implement Stage 2 (`stage2_dedup_chirality.cpp`)**
  - Run `ShapeUpgrade_UnifySameDomain(shape, true, true, false)` (`SetLinearTolerance(1e-3)`, `SetAngularTolerance(1e-3)`) cached per prototype.
  - Compute exact `(V, A)` via `BRepGProp` and area-weighted face centroid covariance eigenvalues `λ_1 <= λ_2 <= λ_3` + eigenvectors `(e_1, e_2, e_3)` via `math_Jacobi`, normalizing by rotation-invariant scale `L_c = sqrt(λ_1 + λ_2 + λ_3)`.
  - Compute third-order normalized moments `m_k` and handedness pseudo-scalar `C = m_1 * m_2 * m_3`.
  - Cluster bodies with relative invariant difference `<= 1.5e-4`, test the 4 proper PCA rotations `SO(3)` (merging identical parts into `bomQuantity`) vs the 4 improper reflections `O(3) \ SO(3)` (creating linked `'left'` and `'right'` mirror pairs with `mirrorPartnerFileId` and `MIRROR_PAIR_OPPOSITE_BEND_HANDEDNESS`).

- [x] **Step 3: Implement Stage 3 (`stage3_dual_skin_aag.cpp`)**
  - Construct `AAG` over faces and shared edges (`Concave`, `Convex`, `Smooth_G1`, `Razor_180`).
  - Measure sheet thickness `t in [0.3, 25.0] mm` across anti-parallel planar pairs verified by `IntCurvesFace_ShapeIntersector` inward ray-casting (with coaxial cylinder/cone fallback for pure rolled/conical parts).
  - Detect high-area doubly-curved faces (`|K_G| > 1e-5 mm^-2` via `BRepLProp_SLProps`) -> `'freeform_non_developable'`.
  - Distinguish hollow tubes (`closed_tube_or_profile`: `>= 2` disconnected rim loops wrapping `360°` with no base plate) from 5-sided welded sheet boxes (`folded_sheet` with 1 top rim loop) and non-sheet hardware/CNC blocks (`solid_or_hardware`: paired uniform-thickness skin ratio `< 0.70`).

---

## Task 3: Stages 4–9 (Local Features, Spanning Tree Auto-Rip, Shop Compensation `R_{n,shop}`, Minimum OBB, Duflou Foil & Exporters)

**Files:**
- Create: `step-unfold-engine/src/stage4_local_features.cpp`
- Create: `step-unfold-engine/src/stage5_6_7_unfold.cpp`
- Create: `step-unfold-engine/src/stage8_obb_dfm.cpp`
- Create: `step-unfold-engine/src/stage9_exporters.cpp`
- Create: `step-unfold-engine/src/shsp_pipeline.cpp`
- Create: `step-unfold-engine/src/cli_main.cpp`

- [x] **Step 1: Implement Stage 4 (`stage4_7_unfold.cpp`)**
  - Countersink/Counterbore: intersect opposite skin inner wire projections `P_cut = π(W_A) ∩ π(W_B)` via `Clipper2::Intersect` (`min D` on `Layer 0`, outer union circle on `COUNTERSINK_MARK`, `lockMirrorInNesting = true`, `COUNTERSINK_MIN_DIAMETER_APPLIED`).
  - Forming features (`CWEF / CBEF`): suppress closed beads/dimples (`CBEF == 0`) from `Layer 0` onto `FORMING_MARK`; keep only open tear slits (`CBEF > 0`) on `Layer 0` for louvers/lances (`FORMING_FEATURE_SUPPRESSED`).
  - Zero-radius sharp bends (`R_i = 0`): synthesize `Virtual Bend` nodes for both `R_o = t` cylindrical-outer corners and `R_o = 0` sharp mitered corners (`d(e_in, e_out) = t / cos(θ/2) ± 3% t`), clipping both flanges to the canonical `R_CAD = 0` inner tangent line (`ZERO_RADIUS_SHARP_BEND_SYNTHESIZED`).
  - Hem `180°`: extract parallel return flanges (`θ in [170°, 180°]`), apply `BD_hem = rule.hemDeductionMm ?? 1.6 * t`, `strokesCount = 2`.
  - Conical bends (`GeomAbs_Cone`): analytical circular-sector unrolling on neutral cone (`STEP_CONE`, `<= 10°` per step guideline).

- [x] **Step 2: Implement Stages 5–7 (`stage4_7_unfold.cpp` + `compensation_math.cpp`)**
  - Build flange-bend graph; if `E_s = E_c - F + 1 > 0`, search spanning trees ordered by ascending total ripped seam length `∑ L_e` (tie-breaking sharp corners before filleted bends), validating zero 2D overlap (`Area(P_i ∩ P_j) < 2e-2 mm²` in `Clipper2`) and emitting `AUTO_RIPPED_CLOSED_CORNER`.
  - Compute `R_{n,shop}`, positive `BA_shop(θ) = θ_rad * R_{n,shop} > 0`, and `Δ_{trim/side}(θ) = (R_{i,actual} - R_{i,CAD}) * tan(θ/2)` matching `bendCompensationService.ts` exactly across `'shop_bend_deduction'`, `'k_factor'`, and `'din_6935'`.
  - Unroll cylindrical bend faces in `(u, v)` parameter space so cutouts crossing bend zones map continuously across `BA_shop(θ)`, unioning all flange and bend strips in `Clipper2` (`10^5` scale) and grouping collinear/split bends into `BendLineGroupMeta`.

- [x] **Step 3: Implement Stage 8 (`stage8_obb_dfm.cpp`) & Stage 9 (`stage9_exporters.cpp`)**
  - Rotate flat pattern to `Minimum-Area OBB` via Convex Hull + Rotating Calipers (or lock X-axis when `hasDirectionalSurface` is true).
  - Run rapid DFM checks: `FLANGE_SHORTER_THAN_VDIE_MIN` (`L < 0.5V + 2t`), `JOGGLE_OFFSET_TOOLING_REQUIRED`, `HOLE_NEAR_BEND_DISTORTION` (`d < 1.5t + R_{i,actual}`), and 2.5D Duflou Limited Flange Extension Foil backward unbending collision search (`POTENTIAL_PRESS_BRAKE_COLLISION`).
  - Export `annotated.dxf` (`AC1021` UTF-8 with CypCut layers `0`, `BEND_UP`, `BEND_DOWN`, `BEND_NOTE`, `COUNTERSINK_MARK`, `FORMING_MARK`), `clean_cut.dxf` (`Layer 0` only), binary glTF 2.0 `preview.glb` (`BRepMesh_IncrementalMesh` with tagged face materials), `180x180` shaded SVG `isometricThumbDataUrl`, and `manifest.json`.

---

## Task 4: Native C++20 Build (`binaries/smartcut-step-unfold.exe`) & 12-Case Parametric CAD Benchmark Suite

**Files:**
- Create: `step-unfold-engine/CMakeLists.txt`
- Create: `step-unfold-engine/tests/shsp_benchmark_tests.cpp`
- Create: `step-unfold-engine/build-native.ps1`

- [x] **Step 1: Write `shsp_benchmark_tests.cpp` generating real 3D B-Rep solids & STEP files via OCCT**
  - Test 1: Angle accuracy sweep (`30°, 45°, 90°, 135°`) on `2.0 mm Mild Steel` (`V16, BD_90 = 3.4 mm`) for both `R_i = 2.0 mm` and sharp `R_i = 0` — assert `|ΔW| <= 0.05 mm` and `|ΔH| <= 0.05 mm` (strictly well inside `<= 0.15 mm` gate!).
  - Test 2: Multi-level `NAUO` STEP Assembly containing: `2x` identical U-channels (`SO(3)` rotated), `1x Left + 1x Right` asymmetric chiral brackets (`O(3)\SO(3)` mirrored), `2x` M8 hex bolts (`solid_or_hardware`), and `1x` RHS `50x50x2` hollow tube (`closed_tube_or_profile`).
  - Test 3: Flattened Multi-body `TopoDS_Compound` (`3` distinct sheet-metal solids inside a single STEP compound).
  - Test 4: Sharp bend `R_i = 0` Variant 1 (`R_o = t`) and Variant 2 (`R_o = 0` mitered sharp corner) — assert identical flat length within `<= 0.05 mm` and `ZERO_RADIUS_SHARP_BEND_SYNTHESIZED`.
  - Test 5: Countersink through-hole (`Ø10 mm x 90°` top cone -> `Ø5.2 mm` bottom cylinder, plus knife-edge countersink) — assert `Layer 0` cuts exact `Ø5.2 mm` (`min D`), `COUNTERSINK_MARK` has `Ø10.0 mm`, `countersinkCount >= 1`, and `lockMirrorInNesting === true`.
  - Test 6: `Hem 180°` (`L_outer1 = 80 mm`, `L_hem = 15 mm`, `t = 2.0 mm`) — assert no `NaN/Inf`, flat length `= 80 + 15 - 3.2 = 91.80 mm ± 0.10 mm`, and `effectiveBendStrokes === 2`.
  - Test 7: Closed Bead (`CBEF == 0`) & Open Louver (`CBEF > 0`) — assert closed bead produces `0` interior hole cuts on `Layer 0` (only `FORMING_MARK`), while louver emits pre-pierce slit on `Layer 0` + hood on `FORMING_MARK`.
  - Test 8: Conical bend (`STEP_CONE`, `90°` sector frustum) — assert analytical sector flat dimensions within `<= 0.15 mm` and `STEP_CONE` bend lines.
  - Test 9: Cutout across `90°` bend — assert split coaxial bend merges into `1` `BendLineGroupMeta` (`effectiveBendStrokes === 1`) and `Layer 0` outer/cutout contour is 100% closed with stretched UV cutout width.
  - Test 10: 5-sided closed welded box (`200 x 150 x 50 mm`, `t = 2.0 mm`, 4 vertical corners welded) — assert `autoRippedSeamCount === 4`, `autoRippedLengthMm ≈ 200 mm` (ripping the 4 shortest `50 mm` vertical edges rather than `150/200 mm` bottom edges!), `0` 2D overlap, cross flat pattern `≈ (200 + 2*50 - 2*3.4) x (150 + 2*50 - 2*3.4) = 293.20 x 243.20 mm ± 0.15 mm`, and `AUTO_RIPPED_CLOSED_CORNER`.
  - Test 11: Deep narrow return-flange U-channel + short flange + hole near bend — assert `POTENTIAL_PRESS_BRAKE_COLLISION`, `FLANGE_SHORTER_THAN_VDIE_MIN`, and `HOLE_NEAR_BEND_DISTORTION`.
  - Test 12: Imperial `INCH` unit STEP file (`4.0 in x 2.0 in x 0.07874 in`) — assert `unitScaleToMm ≈ 25.4` and flat dimensions `101.60 x 50.80 mm ± 0.05 mm`.
  - Test 13: NURBS/BSpline-converted `90°` L-bracket (`BRepBuilderAPI_NurbsConvert`) — assert analytical cylinder recovery (`140.0 x 106.60 mm ± 0.10 mm`, `effectiveBendStrokes === 1`).
  - Test 14: Through-hole underneath overhanging `Hem 180°` lip + Non-convex L-shaped cutout — assert exact `CIRCLE` / `LWPOLYLINE` cut preserved on `Layer 0` (`formingFeatureCount === 0`).
  - Test 15: Mixed `Planar + Conical Bend + Planar` (`STEP_CONE <= 10°/bump`, `strokesCount >= 9`, full unfolded area) + $360^\circ$ seamless closed frustum classified as `closed_tube_or_profile`.
  - Test 16: Collinear end tabs obstructed by middle flange (`effectiveBendStrokes === 3`, not falsely merged) + Laterally disjoint `UP`/`DOWN` parallel tabs (`0` false `JOGGLE_OFFSET_TOOLING_REQUIRED` or `POTENTIAL_PRESS_BRAKE_COLLISION`).
  - Test 17: `35°`-rotated 3D plate (`Rotating Calipers Minimum OBB` -> `100.0 x 50.0 mm` with & without `hasDirectionalSurface`), `AUTO_RIP_SEAM` material in `preview.glb` + `#f43f5e` seam highlight in `isometricThumbDataUrl`, and Vietnamese UTF-8 file/directory round-trip on Windows.

- [x] **Step 2: Build `binaries/smartcut-step-unfold.exe` & `shsp_engine_tests.exe` via MSVC + Ninja and run all 17 native tests**

Run: `powershell -ExecutionPolicy Bypass -File step-unfold-engine/build-native.ps1`
Expected: `17/17` native C++ benchmark tests PASS (`exit 0`), `binaries/smartcut-step-unfold.exe` generated cleanly (`12.58 MB`).

---

## Task 5: WebAssembly Compilation (`public/wasm/smart_cut_step_wasm.wasm`) & Lazy `stepUnfold.worker.ts`

**Files:**
- Create: `step-unfold-wasm/Cargo.toml`
- Create: `step-unfold-wasm/build.rs`
- Create: `step-unfold-wasm/src/wasi_stub.rs`
- Create: `step-unfold-wasm/src/lib.rs`
- Create: `step-unfold-wasm/build-wasm.ps1`
- Create: `smart-cut-quote/src/platform/web/worker/stepUnfold.worker.ts`
- Modify: `smart-cut-quote/scripts/obfuscate.mjs`
- Create: `smart-cut-quote/scripts/verify-step-worker-browser-e2e.mjs`

- [x] **Step 1: Build `step-unfold-wasm` linking `step-unfold-engine` C++20 sources + `occt-wasm32` into `public/wasm/smart_cut_step_wasm.wasm` + `.js`**
  - Compile C++20 `shsp_core` + `Clipper2` via `wasi-sdk-33 clang++` (`-std=c++20 -Os -fwasm-exceptions -fexceptions -mllvm -wasm-use-legacy-eh=true`), link with `occt-wasm32` static archives + `wasi_stub.rs` + `__wasm_call_ctors()`, and run `wasm-bindgen --target web` producing `smart-cut-quote/public/wasm/smart_cut_step_wasm.wasm` (`12.82 MB`, well under Cloudflare Pages' `25 MiB` limit!) and `smart-cut-quote/public/wasm/smart_cut_step_wasm.js`.

- [x] **Step 2: Create `stepUnfold.worker.ts` with `credentials: 'same-origin'` behind `__Host-sc_gate` and SHA-256 versioned IndexedDB WASM cache**
  - Lazy-loads `/wasm/smart_cut_step_wasm.js` and `/wasm/smart_cut_step_wasm.wasm` with `fetch(wasmUrl, { credentials: 'same-origin' })` so `edgeShield.ts`'s HMAC-SHA256 `__Host-sc_gate` cookie is always sent.
  - Caches raw WASM bytes in IndexedDB (`smartcut_step_wasm_cache_v1`) keyed by SHA-256 digest of `smart_cut_step_wasm.js`, auto-evicts superseded versions, self-heals corrupted entries via `cache: 'reload'`, closes `IDBDatabase` handles cleanly, and is verified E2E in real Headless Chromium (`verify-step-worker-browser-e2e.mjs`).

---

## Task 6: `PlatformAdapter` Integration (`TauriPlatform` & `WebComputeService`), `duplicateDetectionService`, & End-to-End Vitest Suite

**Files:**
- Create: `smart-cut-quote/src-tauri/src/commands/step_unfold.rs`
- Modify: `smart-cut-quote/src-tauri/src/commands/mod.rs`
- Modify: `smart-cut-quote/src-tauri/src/lib.rs`
- Modify: `smart-cut-quote/src-tauri/tauri.conf.json`
- Modify: `smart-cut-quote/src/platform/types.ts`
- Modify: `smart-cut-quote/src/platform/tauri/TauriPlatform.ts`
- Modify: `smart-cut-quote/src/platform/web/WebComputeService.ts`
- Modify: `packages/core/src/services/duplicateDetectionService.ts`
- Modify: `smart-cut-quote/src/platform/__tests__/webAntiCloneShield.test.ts`
- Create: `smart-cut-quote/src/__tests__/milestone2StepUnfoldEngine.test.ts`
- Modify: `docs/PROJECT_STATUS.md`

- [x] **Step 1: Implement `src-tauri/src/commands/step_unfold.rs` & wire `TauriPlatform.ts` + `WebComputeService.ts`**
  - Desktop Rust command validates `.step` / `.stp` path via `validate_local_non_unc_file_path` (blocking UNC/SMB, ADS, symlinks/reparse points, reserved names), enforces `ensure_active_license()`, writes `request.json` to `%TEMP%/scq-step-<uuid>/`, spawns `smartcut-step-unfold.exe` (`CREATE_NO_WINDOW`, `120s` timeout), reads `manifest.json`, and returns `StepUnfoldManifest`.
  - `WebComputeService.unfoldStepAssembly` reads binary `.step` from `WebFileService`, enforces the `<= 80 MB` Web safety limit, executes WASM (via `stepUnfold.worker.ts` in browser or direct WASM initialization in Node/Vitest), ingests generated `annotated.dxf`, `clean_cut.dxf`, and `preview.glb` into `WebFileService` (`vfs://workspace/...`), and returns `StepUnfoldManifest` with live VFS paths.

- [x] **Step 2: Write and run `milestone2StepUnfoldEngine.test.ts` + `cargo test` + `tsc` + full `vitest` + Desktop/Web builds**
  - Verify 100% parity between Native `.exe` CLI and Web `.wasm` outputs across multi-level assemblies, mirrored L/R parts, `R_i = 0`, countersink `min D`, hem `180°`, cutout across bend, closed-box auto-rip, `30°/45°/90°/135°` accuracy `<= 0.15 mm`, and `edgeShield.ts` protection.
  - Run full verification gate:
    1. `step-unfold-engine` native test suite (`shsp_engine_tests.exe`)
    2. `cargo test` in `smart-cut-quote/src-tauri`
    3. `npx tsc --noEmit` in `packages/core` and `smart-cut-quote`
    4. `npx vitest run` (`100% PASS` across all existing + Milestone 2 tests)
    5. `npm run build:no-obfuscate` (Desktop frontend + Rust `cargo check`) & `npm run build:web` (`0` `console.log(` in `dist/assets/*.js`)
  - Update `docs/PROJECT_STATUS.md` with complete evidence.
