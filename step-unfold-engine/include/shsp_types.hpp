#pragma once

#include <TopoDS_Face.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Wire.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax3.hxx>
#include <gp_Cone.hxx>
#include <gp_Cylinder.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <array>
#include <cstdint>
#include <optional>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

namespace shsp {

struct Point2D {
  double x = 0.0;
  double y = 0.0;
};

struct Segment2D {
  Point2D start{};
  Point2D end{};
};

struct ShopBendDeductionRuleDto {
  std::string materialGroup = "Mild Steel";
  double thicknessMm = 2.0;
  double vDieWidthMm = 16.0;
  double bendDeduction90Mm = 3.4;
  std::optional<double> hemDeductionMm = std::nullopt;
};

struct StepUnfoldRequestDto {
  std::string requestId = "req-default";
  std::string stepFilePath;
  std::string displayFileName = "part.step";
  std::string materialGroup = "Mild Steel";
  double densityKgPerDm3 = 7.85;
  double utsMpa = 420.0;
  bool hasDirectionalSurface = false;
  std::string compensationMode = "shop_bend_deduction"; // 'shop_bend_deduction' | 'k_factor' | 'din_6935'
  double defaultKFactor = 0.38;
  std::vector<ShopBendDeductionRuleDto> shopRules;
  std::string dxfExportVariant = "cypcut_annotated"; // 'cypcut_annotated' | 'clean_cut_only'
};

struct StepDfmWarningDto {
  std::string code;
  std::string severity = "warning"; // 'info' | 'warning' | 'error'
  std::string messageVi;
  std::string messageEn;
  std::vector<std::string> relatedFeatureIds;
};

struct BendLineGroupMetaDto {
  std::string groupId;
  std::string direction = "UP"; // 'UP' | 'DOWN' | 'HEM_UP' | 'HEM_DOWN' | 'STEP_CONE'
  double angleDeg = 90.0;
  double cadInnerRadiusMm = 0.0;
  double effectiveInnerRadiusMm = 0.0;
  double activeLengthMm = 0.0;
  double spanLengthMm = 0.0;
  int strokesCount = 1;
  double estimatedTonnage = 0.0;
  std::vector<Segment2D> segments2D;
};

struct SheetMetalPartMetaDto {
  std::string sourceFormat = "step_3d";
  std::string sourceStepFileName;
  std::string stepSolidId;
  std::string canonicalGeometryHash;
  std::string classification = "solid_or_hardware";
  double detectedThicknessMm = 0.0;
  double netAreaMm2 = 0.0;
  double partWeightKg = 0.0;
  std::string chirality = "symmetric"; // 'symmetric' | 'left' | 'right'
  std::optional<std::string> mirrorPartnerFileId = std::nullopt;
  int autoRippedSeamCount = 0;
  double autoRippedLengthMm = 0.0;
  int countersinkCount = 0;
  int formingFeatureCount = 0;
  std::vector<BendLineGroupMetaDto> bendGroups;
  int effectiveBendStrokes = 0;
  double maxBendSpanMm = 0.0;
  double maxRequiredTonnage = 0.0;
  bool lockMirrorInNesting = false;
  std::optional<std::string> isometricThumbDataUrl = std::nullopt;
  std::vector<StepDfmWarningDto> dfmWarnings;
};

struct Bbox3DDto {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
};

struct StepExtractedPartItemDto {
  std::string partId;
  std::string partName;
  int bomQuantity = 1;
  std::string classification = "solid_or_hardware";
  bool unfoldSuccess = false;
  std::optional<std::string> unfoldErrorMessage = std::nullopt;
  Bbox3DDto bbox3DMm{};
  std::optional<double> flatWidthMm = std::nullopt;
  std::optional<double> flatHeightMm = std::nullopt;
  std::optional<std::string> previewMeshGlbPath = std::nullopt;
  std::optional<std::string> annotatedDxfPath = std::nullopt;
  std::optional<std::string> cleanCutDxfPath = std::nullopt;
  SheetMetalPartMetaDto meta{};
};

struct StepUnfoldManifestDto {
  std::string requestId;
  std::string sourceFileName;
  double unitScaleToMm = 1.0;
  int totalRawOccurrences = 0;
  std::vector<StepExtractedPartItemDto> uniqueParts;
  int64_t elapsedMs = 0;
};

struct MemoryOutputFile {
  std::string fileName;
  bool isBinary = false;
  std::string textContent;
  std::vector<uint8_t> binaryContent;
};

struct StepUnfoldMemoryBundle {
  StepUnfoldManifestDto manifest;
  std::vector<MemoryOutputFile> files;
};

// ============================================================================
// Internal Geometric Pipeline Structures (Stages 1..9)
// ============================================================================

struct ExpandedRawBody {
  int rawIndex = 0;
  std::string rawName;
  TopoDS_Shape shape; // Scaled to mm, positive orientation
  bool wasOpenShellSewn = false;
  bool isClosedSolid = true;
};

struct BodyInvariantSignature {
  double volumeMm3 = 0.0;
  double surfaceAreaMm2 = 0.0;
  std::array<double, 3> covEigenvalues{0.0, 0.0, 0.0}; // sorted ascending
  std::array<gp_Dir, 3> pcaAxes{gp_Dir(1, 0, 0), gp_Dir(0, 1, 0), gp_Dir(0, 0, 1)}; // right-handed
  gp_Pnt areaCentroid{0.0, 0.0, 0.0};
  double scaleLc = 1.0;
  std::array<double, 3> thirdMoments{0.0, 0.0, 0.0};
  double handednessC = 0.0;
  double radialDetHandedness = 0.0; // SO(3)-invariant det([v^(1), v^(2), v^(3)]) fallback
  bool hasDistinctAxes = false;
  Bbox3DDto canonicalBbox{};
  std::vector<std::pair<gp_Pnt, double>> localFaceCentroids; // in PCA frame
};

struct UniquePartPrototype {
  std::string partId;
  std::string partName;
  int bomQuantity = 1;
  TopoDS_Shape unifiedShape;
  BodyInvariantSignature sig;
  std::string canonicalHash;
  std::string chirality = "symmetric"; // 'symmetric' | 'left' | 'right'
  std::optional<std::string> mirrorPartnerPartId = std::nullopt;
  bool isChiralMirrorMember = false;
};

enum class SurfaceKind {
  Plane,
  Cylinder,
  Cone,
  Torus,
  Sphere,
  BSpline,
  Other
};

enum class DihedralKind {
  SmoothG1,
  Concave,
  Convex,
  Razor180,
  Unknown
};

struct AagFaceNode {
  int faceIdx = 0; // 0-based index into faceMap (1-based in OCCT)
  TopoDS_Face face;
  SurfaceKind kind = SurfaceKind::Other;
  double areaMm2 = 0.0;
  gp_Pnt centroid{0.0, 0.0, 0.0};
  gp_Dir sampleOutwardNormal{0.0, 0.0, 1.0};
  gp_Pln plane{};
  gp_Cylinder cylinder{};
  gp_Cone cone{};
  double cylinderAngleSpanRad = 0.0;
  double maxAbsGaussianCurvature = 0.0;
  int skinSide = 0; // 0 = trim/feature, 1 = skin A (reference), 2 = skin B (opposite)
  int oppositeFaceIdx = -1;
};

struct AagEdgeLink {
  int edgeIdx = 0;
  TopoDS_Edge edge;
  int faceA = -1;
  int faceB = -1;
  double lengthMm = 0.0;
  gp_Pnt midpoint{0.0, 0.0, 0.0};
  gp_Dir tangentDir{1.0, 0.0, 0.0};
  bool isLinear = false;
  DihedralKind dihedral = DihedralKind::Unknown;
  double deflectionAngleDeg = 0.0; // 0 = smooth coplanar/G1, 90 = right angle
};

struct DualSkinAnalysisResult {
  std::string classification = "solid_or_hardware";
  double detectedThicknessMm = 0.0;
  std::vector<AagFaceNode> faces;
  std::vector<AagEdgeLink> edges;
  std::vector<std::vector<int>> faceAdjEdges;
  int seedFaceSkin1 = -1;
  int seedFaceSkin2 = -1;
};

struct CircleHole2D {
  Point2D center{};
  double radiusMm = 0.0;
};

struct CountersinkMark2D {
  Point2D center{};
  double innerRadiusMm = 0.0;
  double outerRadiusMm = 0.0;
  bool onTopSide = true;
};

struct FormingMark2D {
  std::vector<Point2D> outlineLoop;
  std::string label;
  bool isAutoRipSeam = false;
};

struct BendMarkSegment2D {
  std::string groupId;
  std::string direction = "UP";
  double angleDeg = 90.0;
  double cadInnerRadiusMm = 0.0;
  double effectiveInnerRadiusMm = 0.0;
  Point2D start{};
  Point2D end{};
  gp_Ax1 axis3D{};
  int bendConnId = -1;
};

struct Flat2DPartPattern {
  bool success = false;
  std::string errorMessage;
  double flatWidthMm = 0.0;
  double flatHeightMm = 0.0;
  double netAreaMm2 = 0.0;
  std::vector<std::vector<Point2D>> outerLoops;      // CCW closed loops on Layer 0
  std::vector<std::vector<Point2D>> polyHoleLoops;   // CW non-circular inner holes on Layer 0
  std::vector<CircleHole2D> circleHoles;             // Exact circular inner holes on Layer 0
  std::vector<Segment2D> openCutSlits;               // Pre-pierce louver slits on Layer 0
  std::vector<CountersinkMark2D> countersinkMarks;   // COUNTERSINK_MARK layer
  std::vector<FormingMark2D> formingMarks;           // FORMING_MARK layer
  std::vector<BendLineGroupMetaDto> bendGroups;      // BEND_UP / BEND_DOWN / BEND_NOTE
  int autoRippedSeamCount = 0;
  double autoRippedLengthMm = 0.0;
  int countersinkCount = 0;
  int formingFeatureCount = 0;
  bool lockMirrorInNesting = false;
  std::unordered_set<int> bendFaceIndices3D;
  std::unordered_set<int> formingFaceIndices3D;
  std::unordered_set<int> rippedFaceIndices3D;
  std::vector<TopoDS_Edge> autoRippedEdges3D;
  std::vector<StepDfmWarningDto> dfmWarnings;
};

} // namespace shsp
