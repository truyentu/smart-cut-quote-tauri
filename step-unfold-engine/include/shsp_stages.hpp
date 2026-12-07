#pragma once

#include "shsp_types.hpp"
#include <istream>
#include <string>
#include <vector>

namespace shsp {

// Stage 1: Read STEP stream/file, detect & normalize units to mm, extract NAUO/product names,
// recursively expand Compounds/CompSolids, materialize mirrored transforms, sew open shells.
struct Stage1Output {
  double unitScaleToMm = 1.0;
  std::vector<ExpandedRawBody> rawBodies;
};

Stage1Output runStage1ReadStream(std::istream& stepStream, const std::string& virtualName);
Stage1Output runStage1ReadFile(const std::string& filePath);

// Stage 2: UnifySameDomain, rotation-invariant clustering, pseudo-scalar C & PCA O(3) chirality.
std::vector<UniquePartPrototype> runStage2DedupAndChirality(const std::vector<ExpandedRawBody>& rawBodies);

// Stage 3: Dual-Skin AAG construction, ray-cast thickness measurement, non-sheet filtering.
DualSkinAnalysisResult runStage3DualSkinAag(const TopoDS_Shape& unifiedShape);

// Shared compensation helper (exact parity with packages/core/src/services/bendCompensationService.ts)
struct AngleScaledComp {
  double vDieWidthMm = 16.0;
  double actualInnerRadiusMm = 2.56;
  double neutralRadiusShopMm = 2.6;
  double bendAllowanceShopMm = 4.0;
  double trimSetbackPerSideMm = 0.0;
  double hemDeductionMm = 3.2;
};

ShopBendDeductionRuleDto resolveShopRule(
    const std::string& materialGroup,
    double thicknessMm,
    const std::vector<ShopBendDeductionRuleDto>& customRules);

AngleScaledComp computeAngleScaledCompensation(
    double angleDeg,
    double thicknessMm,
    double cadInnerRadiusMm,
    const std::string& materialGroup,
    const std::string& mode,
    double defaultKFactor,
    const std::vector<ShopBendDeductionRuleDto>& customRules);

double estimateAirBendingTonnage(
    double thicknessMm,
    double activeLengthMm,
    double vDieWidthMm,
    double utsMpa);

double estimatePartWeightKg(
    double netAreaMm2,
    double thicknessMm,
    double densityKgPerDm3);

// Stages 4..7: Local feature extraction (Countersink min D, Bead/Louver CWEF/CBEF, Sharp R_i=0,
// Hem 180°, Conical bend), Collinear bend grouping, Spanning Tree Auto-Rip + Clipper2 overlap check,
// and Sign-safe Vietnamese Shop Unfolding.
Flat2DPartPattern runStages4To7Unfold(
    const UniquePartPrototype& proto,
    const DualSkinAnalysisResult& aag,
    const StepUnfoldRequestDto& request);

// Stage 8: Rotating Calipers Minimum OBB & Rapid DFM + 2.5D Duflou Foil Press-Brake Collision check.
void runStage8MinimumObbAndDfm(
    Flat2DPartPattern& pattern,
    const UniquePartPrototype& proto,
    const DualSkinAnalysisResult& aag,
    const StepUnfoldRequestDto& request);

// Stage 9: Exporters (AC1021 CypCut DXF, Binary glTF 2.0 GLB, Isometric Shaded SVG Data URL, JSON).
std::string exportFlatPatternDxf(const Flat2DPartPattern& pattern, bool annotatedCypCut);
std::vector<uint8_t> exportPartPreviewGlb(
    const TopoDS_Shape& shape,
    const Flat2DPartPattern* patternOpt);
std::string renderIsometricSvgDataUrl(
    const TopoDS_Shape& shape,
    const Flat2DPartPattern* patternOpt);

StepUnfoldRequestDto parseRequestJson(const std::string& jsonText);
std::string serializeManifestJson(const StepUnfoldManifestDto& manifest);
std::string serializeMemoryBundleJson(const StepUnfoldMemoryBundle& bundle);

} // namespace shsp
