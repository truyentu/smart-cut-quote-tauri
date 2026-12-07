#include "shsp_pipeline.hpp"
#include "shsp_stages.hpp"
#include "shsp_utf8_fs.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeSolid.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepBuilderAPI_NurbsConvert.hxx>
#include <BRepBuilderAPI_Sewing.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeRevol.hxx>
#include <BRep_Builder.hxx>
#include <DESTEP_Parameters.hxx>
#include <GC_MakeArcOfCircle.hxx>
#include <STEPControl_StepModelType.hxx>
#include <STEPControl_Writer.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <TopoDS_Wire.hxx>
#include <UnitsMethods.hxx>
#include <UnitsMethods_LengthUnit.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

namespace {

#define SHSP_ASSERT(cond, msg)                                                                   \
  do {                                                                                           \
    if (!(cond)) {                                                                               \
      std::ostringstream _oss;                                                                   \
      _oss << "ASSERTION FAILED at line " << __LINE__ << ": " << msg;                            \
      throw std::runtime_error(_oss.str());                                                      \
    }                                                                                            \
  } while (0)

std::string writeShapeToStepBytes(
    const TopoDS_Shape& shape,
    bool assemblyMode = false,
    UnitsMethods_LengthUnit unit = UnitsMethods_LengthUnit_Millimeter) {
  STEPControl_Writer writer;
  DESTEP_Parameters params;
  params.WriteAssembly = assemblyMode
                             ? DESTEP_Parameters::WriteMode_Assembly_On
                             : DESTEP_Parameters::WriteMode_Assembly_Off;
  params.WriteUnit = unit;
  params.WriteSchema = DESTEP_Parameters::WriteMode_StepSchema_AP214IS;

  // Note: STEPControl_Writer scales FROM current CasCadeLengthUnit (mm) TO WriteUnit!
  UnitsMethods::SetCasCadeLengthUnit(1.0, UnitsMethods_LengthUnit_Millimeter);
  const IFSelect_ReturnStatus trStat =
      writer.Transfer(shape, STEPControl_AsIs, params, true);
  SHSP_ASSERT(trStat == IFSelect_RetDone, "STEPControl_Writer::Transfer failed");

  std::ostringstream oss(std::ios::out | std::ios::binary);
  const IFSelect_ReturnStatus wrStat = writer.WriteStream(oss);
  SHSP_ASSERT(wrStat == IFSelect_RetDone, "STEPControl_Writer::WriteStream failed");
  return oss.str();
}

void maybeExportFixture(
    const std::string& exportDir,
    const std::string& fileName,
    const std::string& stepContent) {
  if (exportDir.empty()) return;
  namespace fs = std::filesystem;
  fs::create_directories(exportDir);
  std::ofstream ofs(fs::path(exportDir) / fileName, std::ios::binary);
  ofs.write(stepContent.data(), static_cast<std::streamsize>(stepContent.size()));
}

shsp::StepUnfoldManifestDto unfoldStepString(
    const std::string& stepText,
    const std::string& displayName = "test.step",
    const std::string& materialGroup = "Mild Steel") {
  shsp::StepUnfoldRequestDto req;
  req.requestId = "bench-req";
  req.displayFileName = displayName;
  req.materialGroup = materialGroup;
  req.compensationMode = "shop_bend_deduction";
  req.defaultKFactor = 0.38;
  const auto bundle = shsp::runShspPipelineFromMemory(
      reinterpret_cast<const uint8_t*>(stepText.data()), stepText.size(), req);
  return bundle.manifest;
}

// Builds an exact 3D extruded L-bracket with OML leg lengths L1, L2, width W, thickness t,
// CAD inner radius R_i >= 0, and deflection angle thetaDeg in (5, 165].
// When sharpMiteredR0 == true, both inner AND outer bend corners are sharp planes (Variant 2).
TopoDS_Shape makeParametricLBracket(
    double leg1Oml,
    double leg2Oml,
    double widthY,
    double t,
    double cadInnerR,
    double angleDeg,
    bool sharpMiteredR0 = false) {
  const double theta = angleDeg * (M_PI / 180.0);
  const double rIn = sharpMiteredR0 ? 0.0 : std::max(0.0, cadInnerR);
  const double rOut = rIn + t;
  const double s = rOut * std::tan(0.5 * theta);

  const gp_Pnt pOuterStart(-leg1Oml, 0.0, 0.0);
  const gp_Pnt pOuterTan1(-s, 0.0, 0.0);
  const gp_Pnt center(-s, 0.0, rOut);
  const gp_Pnt pOuterTan2(-s + rOut * std::sin(theta), 0.0, rOut * (1.0 - std::cos(theta)));
  const gp_Pnt pOuterEnd(leg2Oml * std::cos(theta), 0.0, leg2Oml * std::sin(theta));

  const gp_Dir leg2Normal(-std::sin(theta), 0.0, std::cos(theta));
  const gp_Pnt pInnerEnd(
      pOuterEnd.X() + t * leg2Normal.X(),
      0.0,
      pOuterEnd.Z() + t * leg2Normal.Z());
  const gp_Pnt pInnerTan2(
      center.X() + rIn * std::sin(theta),
      0.0,
      center.Z() - rIn * std::cos(theta));
  const gp_Pnt pInnerTan1(-s, 0.0, t);
  const gp_Pnt pInnerStart(-leg1Oml, 0.0, t);

  BRepBuilderAPI_MakeWire mw;
  if (sharpMiteredR0) {
    const gp_Pnt omlOrigin(0.0, 0.0, 0.0);
    mw.Add(BRepBuilderAPI_MakeEdge(pOuterStart, omlOrigin));
    mw.Add(BRepBuilderAPI_MakeEdge(omlOrigin, pOuterEnd));
    mw.Add(BRepBuilderAPI_MakeEdge(pOuterEnd, pInnerEnd));
    mw.Add(BRepBuilderAPI_MakeEdge(pInnerEnd, pInnerTan1)); // pInnerTan1 == (-t*tan(theta/2), 0, t)
    mw.Add(BRepBuilderAPI_MakeEdge(pInnerTan1, pInnerStart));
    mw.Add(BRepBuilderAPI_MakeEdge(pInnerStart, pOuterStart));
  } else {
    mw.Add(BRepBuilderAPI_MakeEdge(pOuterStart, pOuterTan1));
    // Midpoint on outer arc at half-angle
    const gp_Pnt pOuterMid(
        center.X() + rOut * std::sin(0.5 * theta),
        0.0,
        center.Z() - rOut * std::cos(0.5 * theta));
    mw.Add(BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(pOuterTan1, pOuterMid, pOuterTan2).Value()));
    mw.Add(BRepBuilderAPI_MakeEdge(pOuterTan2, pOuterEnd));
    mw.Add(BRepBuilderAPI_MakeEdge(pOuterEnd, pInnerEnd));
    if (rIn > 1e-4) {
      mw.Add(BRepBuilderAPI_MakeEdge(pInnerEnd, pInnerTan2));
      const gp_Pnt pInnerMid(
          center.X() + rIn * std::sin(0.5 * theta),
          0.0,
          center.Z() - rIn * std::cos(0.5 * theta));
      mw.Add(BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(pInnerTan2, pInnerMid, pInnerTan1).Value()));
      mw.Add(BRepBuilderAPI_MakeEdge(pInnerTan1, pInnerStart));
    } else {
      // Variant 1: R_i = 0 sharp inner edge, R_o = t cylindrical outer bend!
      mw.Add(BRepBuilderAPI_MakeEdge(pInnerEnd, pInnerTan1));
      mw.Add(BRepBuilderAPI_MakeEdge(pInnerTan1, pInnerStart));
    }
    mw.Add(BRepBuilderAPI_MakeEdge(pInnerStart, pOuterStart));
  }

  SHSP_ASSERT(mw.IsDone(), "Failed building L-bracket profile wire");
  TopoDS_Face profileFace = BRepBuilderAPI_MakeFace(mw.Wire(), true);
  return BRepPrimAPI_MakePrism(profileFace, gp_Vec(0.0, widthY, 0.0)).Shape();
}

// Builds a symmetric U-channel with outer base width `baseOml`, two 90° walls `wallOml`, extrusion `lenY`, `t`, `rIn`
TopoDS_Shape makeSymmetricUChannel(
    double baseOml,
    double wallOml,
    double lenY,
    double t,
    double rIn) {
  const double rOut = rIn + t;
  const double halfB = 0.5 * baseOml;

  // Outer profile from top-left (-halfB, wallOml) -> bottom-left -> bottom-right -> top-right
  const gp_Pnt oTL(-halfB, 0.0, wallOml);
  const gp_Pnt oBL1(-halfB, 0.0, rOut);
  const gp_Pnt cL(-halfB + rOut, 0.0, rOut);
  const gp_Pnt oBMidL(cL.X() - rOut * 0.70710678, 0.0, cL.Z() - rOut * 0.70710678);
  const gp_Pnt oBL2(-halfB + rOut, 0.0, 0.0);

  const gp_Pnt oBR1(halfB - rOut, 0.0, 0.0);
  const gp_Pnt cR(halfB - rOut, 0.0, rOut);
  const gp_Pnt oBMidR(cR.X() + rOut * 0.70710678, 0.0, cR.Z() - rOut * 0.70710678);
  const gp_Pnt oBR2(halfB, 0.0, rOut);
  const gp_Pnt oTR(halfB, 0.0, wallOml);

  const gp_Pnt iTR(halfB - t, 0.0, wallOml);
  const gp_Pnt iBR2(halfB - t, 0.0, rOut);
  const gp_Pnt iBMidR(cR.X() + rIn * 0.70710678, 0.0, cR.Z() - rIn * 0.70710678);
  const gp_Pnt iBR1(halfB - rOut, 0.0, t);

  const gp_Pnt iBL2(-halfB + rOut, 0.0, t);
  const gp_Pnt iBMidL(cL.X() - rIn * 0.70710678, 0.0, cL.Z() - rIn * 0.70710678);
  const gp_Pnt iBL1(-halfB + t, 0.0, rOut);
  const gp_Pnt iTL(-halfB + t, 0.0, wallOml);

  BRepBuilderAPI_MakeWire mw;
  mw.Add(BRepBuilderAPI_MakeEdge(oTL, oBL1));
  mw.Add(BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(oBL1, oBMidL, oBL2).Value()));
  mw.Add(BRepBuilderAPI_MakeEdge(oBL2, oBR1));
  mw.Add(BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(oBR1, oBMidR, oBR2).Value()));
  mw.Add(BRepBuilderAPI_MakeEdge(oBR2, oTR));
  mw.Add(BRepBuilderAPI_MakeEdge(oTR, iTR));
  mw.Add(BRepBuilderAPI_MakeEdge(iTR, iBR2));
  mw.Add(BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(iBR2, iBMidR, iBR1).Value()));
  mw.Add(BRepBuilderAPI_MakeEdge(iBR1, iBL2));
  mw.Add(BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(iBL2, iBMidL, iBL1).Value()));
  mw.Add(BRepBuilderAPI_MakeEdge(iBL1, iTL));
  mw.Add(BRepBuilderAPI_MakeEdge(iTL, oTL));

  TopoDS_Face face = BRepBuilderAPI_MakeFace(mw.Wire(), true);
  return BRepPrimAPI_MakePrism(face, gp_Vec(0.0, lenY, 0.0)).Shape();
}

// Builds a 180-degree Open/Teardrop Hem part: outer base length L1, outer return lip length L2, width W, thickness t, inner radius rIn
TopoDS_Shape makeHem180Part(double outerLeg1, double outerHemLip, double widthY, double t, double rIn) {
  const double rOut = rIn + t;
  // Fold tip at X = 0!
  // Outer curve goes around X in [-rOut..0], center at (-rOut, 0, rOut)
  // Bottom leg outer runs along Z = 0 from X = -outerLeg1 to X = -rOut
  // Semicircle outer runs from (-rOut, 0, 0) through (0, 0, rOut) to (-rOut, 0, 2*rOut)
  // Top hem lip outer runs along Z = 2*rOut from X = -rOut to X = -outerHemLip
  // Top hem lip inner runs along Z = 2*rOut - t from X = -outerHemLip to X = -rOut
  // Inner semicircle runs from (-rOut, 0, 2*rOut - t) through (-rOut + rIn, 0, rOut) to (-rOut, 0, t)
  // Bottom leg inner runs along Z = t from X = -rOut to X = -outerLeg1
  const gp_Pnt p0(-outerLeg1, 0.0, 0.0);
  const gp_Pnt p1(-rOut, 0.0, 0.0);
  const gp_Pnt pOutMid(0.0, 0.0, rOut);
  const gp_Pnt p2(-rOut, 0.0, 2.0 * rOut);
  const gp_Pnt p3(-outerHemLip, 0.0, 2.0 * rOut);
  const gp_Pnt p4(-outerHemLip, 0.0, 2.0 * rOut - t);
  const gp_Pnt p5(-rOut, 0.0, 2.0 * rOut - t);
  const gp_Pnt pInMid(-rOut + rIn, 0.0, rOut);
  const gp_Pnt p6(-rOut, 0.0, t);
  const gp_Pnt p7(-outerLeg1, 0.0, t);

  BRepBuilderAPI_MakeWire mw;
  mw.Add(BRepBuilderAPI_MakeEdge(p0, p1));
  mw.Add(BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(p1, pOutMid, p2).Value()));
  mw.Add(BRepBuilderAPI_MakeEdge(p2, p3));
  mw.Add(BRepBuilderAPI_MakeEdge(p3, p4));
  mw.Add(BRepBuilderAPI_MakeEdge(p4, p5));
  mw.Add(BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(p5, pInMid, p6).Value()));
  mw.Add(BRepBuilderAPI_MakeEdge(p6, p7));
  mw.Add(BRepBuilderAPI_MakeEdge(p7, p0));

  TopoDS_Face face = BRepBuilderAPI_MakeFace(mw.Wire(), true);
  return BRepPrimAPI_MakePrism(face, gp_Vec(0.0, widthY, 0.0)).Shape();
}

bool hasWarningCode(const shsp::SheetMetalPartMetaDto& meta, const std::string& code) {
  for (const auto& w : meta.dfmWarnings) {
    if (w.code == code) return true;
  }
  return false;
}

void runTest1_AngleAccuracySweep(const std::string& fixtureDir) {
  std::cout << "[Test 1] Angle Accuracy Sweep (30, 45, 90, 135 deg) on R_i=2.0 and R_i=0 <= 0.15 mm...\n";
  const double leg1 = 60.0;
  const double leg2 = 50.0;
  const double widthY = 140.0; // Ensure widthY > unfolded leg span so flatHeight == unfolded leg span!
  const double t = 2.0;

  for (double angleDeg : {30.0, 45.0, 90.0, 135.0}) {
    for (double rCad : {2.0, 0.0}) {
      const TopoDS_Shape bracket = makeParametricLBracket(leg1, leg2, widthY, t, rCad, angleDeg, false);
      std::ostringstream fname;
      fname << "angle_" << static_cast<int>(angleDeg) << "_r" << static_cast<int>(rCad) << ".step";
      const std::string stepStr = writeShapeToStepBytes(bracket);
      if (rCad == 2.0) {
        maybeExportFixture(
            fixtureDir,
            "l_bracket_" + std::to_string(static_cast<int>(angleDeg)) + "deg.step",
            stepStr);
      }
      if (angleDeg == 90.0 && rCad == 0.0) {
        maybeExportFixture(fixtureDir, "sharp_r0_90deg.step", stepStr);
      }
      if (angleDeg == 135.0 && rCad == 0.0) {
        maybeExportFixture(fixtureDir, "sharp_r0_135deg.step", stepStr);
      }

      const auto manifest = unfoldStepString(stepStr, fname.str(), "Mild Steel");
      SHSP_ASSERT(manifest.uniqueParts.size() == 1, "Expected 1 unique part");
      const auto& part = manifest.uniqueParts[0];
      SHSP_ASSERT(part.unfoldSuccess, "Unfold must succeed");
      SHSP_ASSERT(std::abs(part.meta.detectedThicknessMm - t) <= 0.05, "Detected thickness mismatch");
      SHSP_ASSERT(part.meta.effectiveBendStrokes == 1, "Expected 1 bend stroke");

      // Exact shop flat length formula
      const auto comp = shsp::computeAngleScaledCompensation(
          angleDeg, t, rCad, "Mild Steel", "shop_bend_deduction", 0.38, {});
      const double ossbActual =
          (comp.actualInnerRadiusMm + t) * std::tan(0.5 * angleDeg * (M_PI / 180.0));
      const double expectedUnfoldedLegSpan =
          (leg1 - ossbActual) + comp.bendAllowanceShopMm + (leg2 - ossbActual);

      const double gotW = part.flatWidthMm.value_or(0.0);
      const double gotH = part.flatHeightMm.value_or(0.0);
      const double expW = std::max(widthY, expectedUnfoldedLegSpan);
      const double expH = std::min(widthY, expectedUnfoldedLegSpan);

      const double errW = std::abs(gotW - expW);
      const double errH = std::abs(gotH - expH);
      std::cout << "   theta=" << angleDeg << " deg, R_CAD=" << rCad
                << " -> expected=(" << expW << " x " << expH << "), got=("
                << gotW << " x " << gotH << "), err=(" << errW << ", " << errH << ") mm\n";
      SHSP_ASSERT(errW <= 0.15 && errH <= 0.15, "Flat dimension error exceeded 0.15 mm gate!");
    }
  }
}

void runTest2_MultiLevelAssemblyMirrorHardwareTube(const std::string& fixtureDir) {
  std::cout << "[Test 2] Multi-level STEP Assembly (2x Identical U, L/R Chiral Pair, 2x Bolts, 1x RHS Tube)...\n";

  // 1. Symmetric U-channel x 2 (rotated 90 deg + translated in 3D -> SO(3) identical!)
  TopoDS_Shape uChan1 = makeSymmetricUChannel(80.0, 40.0, 120.0, 2.0, 2.0);
  gp_Trsf rotSO3;
  rotSO3.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 0.5 * M_PI);
  gp_Trsf shiftSO3;
  shiftSO3.SetTranslation(gp_Vec(200.0, 50.0, 10.0));
  TopoDS_Shape uChan2 = BRepBuilderAPI_Transform(uChan1, shiftSO3 * rotSO3, true).Shape();

  // 2. Asymmetric Chiral Bracket Left + Right (L-bracket 70x45x90 with off-center hole at Y=22!)
  TopoDS_Shape rawL = makeParametricLBracket(70.0, 45.0, 90.0, 2.0, 2.0, 90.0, false);
  TopoDS_Shape offHoleCyl =
      BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(-35.0, 22.0, -5.0), gp_Dir(0, 0, 1)), 6.0, 20.0).Shape();
  TopoDS_Shape chiralLeft = BRepAlgoAPI_Cut(rawL, offHoleCyl).Shape();

  gp_Trsf mirrorX;
  mirrorX.SetMirror(gp_Ax2(gp_Pnt(250.0, 0.0, 0.0), gp_Dir(1, 0, 0)));
  TopoDS_Shape chiralRight = BRepBuilderAPI_Transform(chiralLeft, mirrorX, true).Shape();

  // 3. Hardware solid M8 bolt x 2
  TopoDS_Shape shaft = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 4.0, 28.0).Shape();
  TopoDS_Shape head = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, 28.0), gp_Dir(0, 0, 1)), 7.5, 6.0).Shape();
  TopoDS_Shape bolt1 = BRepAlgoAPI_Fuse(shaft, head).Shape();
  gp_Trsf boltShift1, boltShift2;
  boltShift1.SetTranslation(gp_Vec(-200.0, 0.0, 0.0));
  boltShift2.SetTranslation(gp_Vec(-200.0, 40.0, 0.0));
  TopoDS_Shape b1 = BRepBuilderAPI_Transform(bolt1, boltShift1, true).Shape();
  TopoDS_Shape b2 = BRepBuilderAPI_Transform(bolt1, boltShift2, true).Shape();

  // 4. Closed Rectangular Hollow Tube RHS 50x40x2, L=150
  TopoDS_Shape rhsOuter = BRepPrimAPI_MakeBox(gp_Pnt(-320.0, 0.0, 0.0), 50.0, 40.0, 150.0).Shape();
  TopoDS_Shape rhsInner = BRepPrimAPI_MakeBox(gp_Pnt(-318.0, 2.0, -1.0), 46.0, 36.0, 152.0).Shape();
  TopoDS_Shape rhsTube = BRepAlgoAPI_Cut(rhsOuter, rhsInner).Shape();

  // Build nested 2-level Assembly Compound
  BRep_Builder builder;
  TopoDS_Compound subAssySheet, subAssyHardware, rootAssy;
  builder.MakeCompound(subAssySheet);
  builder.Add(subAssySheet, uChan1);
  builder.Add(subAssySheet, uChan2);
  builder.Add(subAssySheet, chiralLeft);
  builder.Add(subAssySheet, chiralRight);

  builder.MakeCompound(subAssyHardware);
  builder.Add(subAssyHardware, b1);
  builder.Add(subAssyHardware, b2);
  builder.Add(subAssyHardware, rhsTube);

  builder.MakeCompound(rootAssy);
  builder.Add(rootAssy, subAssySheet);
  builder.Add(rootAssy, subAssyHardware);

  const std::string stepStr = writeShapeToStepBytes(rootAssy, true);
  maybeExportFixture(fixtureDir, "assembly_multilevel_lr.step", stepStr);

  const auto manifest = unfoldStepString(stepStr, "assembly_multilevel_lr.step");
  SHSP_ASSERT(manifest.totalRawOccurrences == 7, "Expected 7 total raw occurrences");
  // Expected unique parts: 1 U-channel (qty 2) + Left bracket (qty 1) + Right bracket (qty 1) + Bolt (qty 2) + RHS tube (qty 1) = 5!
  SHSP_ASSERT(manifest.uniqueParts.size() == 5,
              "Expected 5 unique BOM entries, got " + std::to_string(manifest.uniqueParts.size()));

  int foldedCount = 0, hardwareCount = 0, tubeCount = 0, leftCount = 0, rightCount = 0;
  for (const auto& p : manifest.uniqueParts) {
    if (p.classification == "folded_sheet") {
      ++foldedCount;
      SHSP_ASSERT(p.unfoldSuccess, "Folded sheet in assembly must unfold");
      if (p.meta.chirality == "left") {
        ++leftCount;
        SHSP_ASSERT(p.bomQuantity == 1, "Left chiral qty == 1");
        SHSP_ASSERT(p.meta.mirrorPartnerFileId.has_value(), "Left must link mirrorPartnerFileId");
        SHSP_ASSERT(hasWarningCode(p.meta, "MIRROR_PAIR_OPPOSITE_BEND_HANDEDNESS"),
                    "Mirror warning required");
      } else if (p.meta.chirality == "right") {
        ++rightCount;
        SHSP_ASSERT(p.bomQuantity == 1, "Right chiral qty == 1");
        SHSP_ASSERT(p.meta.mirrorPartnerFileId.has_value(), "Right must link mirrorPartnerFileId");
      } else {
        SHSP_ASSERT(p.bomQuantity == 2, "Symmetric U-channel must deduplicate to qty == 2");
        SHSP_ASSERT(p.meta.effectiveBendStrokes == 2, "U-channel has 2 bend strokes");
      }
    } else if (p.classification == "solid_or_hardware") {
      ++hardwareCount;
      SHSP_ASSERT(p.bomQuantity == 2, "M8 bolts must deduplicate to qty == 2");
      SHSP_ASSERT(!p.unfoldSuccess, "Hardware must not unfold");
    } else if (p.classification == "closed_tube_or_profile") {
      ++tubeCount;
      SHSP_ASSERT(p.bomQuantity == 1, "RHS tube qty == 1");
      SHSP_ASSERT(!p.unfoldSuccess, "Closed tube must not unfold");
    }
  }
  SHSP_ASSERT(foldedCount == 3 && leftCount == 1 && rightCount == 1 && hardwareCount == 1 && tubeCount == 1,
              "Assembly BOM classification/chirality counts mismatch");
}

void runTest3_MultiBodyCompound(const std::string& fixtureDir) {
  std::cout << "[Test 3] Flattened Multi-body TopoDS_Compound...\n";
  TopoDS_Shape flatPlate = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), 150.0, 90.0, 2.0).Shape();
  TopoDS_Shape lBrk = makeParametricLBracket(50.0, 50.0, 100.0, 2.0, 2.0, 90.0, false);
  gp_Trsf shift;
  shift.SetTranslation(gp_Vec(250.0, 0.0, 0.0));
  lBrk = BRepBuilderAPI_Transform(lBrk, shift, true).Shape();

  BRep_Builder b;
  TopoDS_Compound comp;
  b.MakeCompound(comp);
  b.Add(comp, flatPlate);
  b.Add(comp, lBrk);

  const std::string stepStr = writeShapeToStepBytes(comp, false);
  maybeExportFixture(fixtureDir, "multibody_compound.step", stepStr);

  const auto manifest = unfoldStepString(stepStr, "multibody_compound.step");
  SHSP_ASSERT(manifest.totalRawOccurrences == 2 && manifest.uniqueParts.size() == 2,
              "Multi-body compound must expand into 2 parts");
  for (const auto& p : manifest.uniqueParts) {
    SHSP_ASSERT(p.unfoldSuccess, "Each body in compound must unfold");
  }
}

void runTest4_SharpZeroRadiusBothVariants(const std::string& fixtureDir) {
  std::cout << "[Test 4] Sharp Zero-Radius Bends R_i = 0 (Variant 1 R_o=t AND Variant 2 Mitered R_o=0)...\n";
  const TopoDS_Shape var1 = makeParametricLBracket(50.0, 50.0, 120.0, 2.0, 0.0, 90.0, false);
  const TopoDS_Shape var2 = makeParametricLBracket(50.0, 50.0, 120.0, 2.0, 0.0, 90.0, true);

  const std::string stepVar2 = writeShapeToStepBytes(var2);
  maybeExportFixture(fixtureDir, "sharp_mitered_r0_ro0.step", stepVar2);

  const auto m1 = unfoldStepString(writeShapeToStepBytes(var1), "var1.step");
  const auto m2 = unfoldStepString(stepVar2, "var2.step");

  SHSP_ASSERT(m1.uniqueParts[0].unfoldSuccess && m2.uniqueParts[0].unfoldSuccess, "Both R=0 variants must unfold");
  // Expected: 50 + 50 - 3.4 = 96.60 mm x 120.00 mm!
  SHSP_ASSERT(std::abs(*m1.uniqueParts[0].flatHeightMm - 96.60) <= 0.08,
              "Variant 1 flatHeight expected 96.60 mm, got " + std::to_string(*m1.uniqueParts[0].flatHeightMm));
  SHSP_ASSERT(std::abs(*m2.uniqueParts[0].flatHeightMm - 96.60) <= 0.08,
              "Variant 2 flatHeight expected 96.60 mm, got " + std::to_string(*m2.uniqueParts[0].flatHeightMm));
  SHSP_ASSERT(hasWarningCode(m2.uniqueParts[0].meta, "ZERO_RADIUS_SHARP_BEND_SYNTHESIZED"),
              "Variant 2 must emit ZERO_RADIUS_SHARP_BEND_SYNTHESIZED");
}

void runTest5_CountersinkMinDiameter(const std::string& fixtureDir) {
  std::cout << "[Test 5] Countersink & Knife-Edge Countersink (min D on Layer 0 + lockMirrorInNesting)...\n";
  TopoDS_Shape plate = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), 120.0, 80.0, 3.0).Shape();

  // Hole 1 at (40, 40): Standard countersink Ø10.0 top (z=3) -> Ø5.2 at z=0.6 + Ø5.2 shaft through z=0
  TopoDS_Shape cylShaft =
      BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(40.0, 40.0, -1.0), gp_Dir(0, 0, 1)), 2.6, 5.0).Shape();
  TopoDS_Shape csCone1 =
      BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(40.0, 40.0, 0.6), gp_Dir(0, 0, 1)), 2.6, 5.0, 2.4).Shape();
  plate = BRepAlgoAPI_Cut(plate, cylShaft).Shape();
  plate = BRepAlgoAPI_Cut(plate, csCone1).Shape();

  // Hole 2 at (85, 40): Knife-edge countersink Ø12.0 bottom (z=0) -> Ø6.0 top (z=3.0)
  TopoDS_Shape knifeCone =
      BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(85.0, 40.0, 0.0), gp_Dir(0, 0, 1)), 6.0, 3.0, 3.0).Shape();
  plate = BRepAlgoAPI_Cut(plate, knifeCone).Shape();

  const std::string stepStr = writeShapeToStepBytes(plate);
  maybeExportFixture(fixtureDir, "countersink_min_d.step", stepStr);

  shsp::StepUnfoldRequestDto req;
  req.displayFileName = "countersink_min_d.step";
  const auto bundle = shsp::runShspPipelineFromMemory(
      reinterpret_cast<const uint8_t*>(stepStr.data()), stepStr.size(), req);
  SHSP_ASSERT(bundle.manifest.uniqueParts.size() == 1, "Expected 1 part");
  const auto& p = bundle.manifest.uniqueParts[0];
  SHSP_ASSERT(p.unfoldSuccess, "Countersink plate must unfold");
  SHSP_ASSERT(p.meta.countersinkCount == 2, "Expected 2 countersinks, got " + std::to_string(p.meta.countersinkCount));
  SHSP_ASSERT(p.meta.lockMirrorInNesting, "Countersink must lock mirror in nesting");
  SHSP_ASSERT(hasWarningCode(p.meta, "COUNTERSINK_MIN_DIAMETER_APPLIED"), "Countersink warning expected");

  // Verify Clean Cut DXF contains exact min radii 2.6 mm and 3.0 mm (and NOT 5.0 or 6.0 mm!)
  std::string cleanDxf;
  for (const auto& f : bundle.files) {
    if (f.fileName.find(".clean_cut.dxf") != std::string::npos) cleanDxf = f.textContent;
  }
  SHSP_ASSERT(!cleanDxf.empty(), "clean_cut.dxf must be generated");
  SHSP_ASSERT(cleanDxf.find("COUNTERSINK_MARK") == std::string::npos, "clean_cut.dxf must have Layer 0 only");
  SHSP_ASSERT(cleanDxf.find("\n40\n2.600") != std::string::npos || cleanDxf.find("\n40\n2.59") != std::string::npos,
              "Layer 0 must cut min radius 2.60 mm (Ø5.2 mm)!");
  SHSP_ASSERT(cleanDxf.find("\n40\n3.000") != std::string::npos || cleanDxf.find("\n40\n2.99") != std::string::npos,
              "Layer 0 must cut knife-edge min radius 3.00 mm (Ø6.0 mm)!");
}

void runTest6_Hem180(const std::string& fixtureDir) {
  std::cout << "[Test 6] Hem 180 deg (BD_hem = 1.6*t, strokesCount = 2)...\n";
  // Outer leg1 = 80 mm, outer hem lip = 18 mm, width = 120 mm, t = 2.0 mm, rIn = 0.5 mm
  // Expected flat span = 80 + 18 - 1.6*2.0 = 94.80 mm!
  const TopoDS_Shape hemPart = makeHem180Part(80.0, 18.0, 120.0, 2.0, 0.5);
  const std::string stepStr = writeShapeToStepBytes(hemPart);
  maybeExportFixture(fixtureDir, "hem_180.step", stepStr);

  const auto manifest = unfoldStepString(stepStr, "hem_180.step");
  const auto& p = manifest.uniqueParts[0];
  SHSP_ASSERT(p.unfoldSuccess, "Hem 180 must unfold without tan(90) NaN!");
  SHSP_ASSERT(p.meta.effectiveBendStrokes == 2, "Hem 180 must count as 2 strokes");
  SHSP_ASSERT(std::abs(*p.flatWidthMm - 120.0) <= 0.08 && std::abs(*p.flatHeightMm - 94.80) <= 0.12,
              "Hem flat dims expected 120.0 x 94.80 mm, got " +
                  std::to_string(*p.flatWidthMm) + " x " + std::to_string(*p.flatHeightMm));
}

void runTest7_BeadAndLouverCwefCbef(const std::string& fixtureDir) {
  std::cout << "[Test 7] Stamped Closed Bead (CBEF=0) & Open Louver (CBEF>0)...\n";
  TopoDS_Shape plate = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), 160.0, 100.0, 2.0).Shape();

  // Closed Bead at (25..65, 30..44): raised hollow stamp dome above Z=2..6, hollow cavity underneath Z=0..4 (CBEF == 0)
  TopoDS_Shape beadOuter = BRepPrimAPI_MakeBox(gp_Pnt(25.0, 30.0, 2.0), 40.0, 14.0, 4.0).Shape();
  TopoDS_Shape beadCavity = BRepPrimAPI_MakeBox(gp_Pnt(27.0, 32.0, -0.1), 36.0, 10.0, 4.1).Shape();
  plate = BRepAlgoAPI_Fuse(plate, beadOuter).Shape();
  plate = BRepAlgoAPI_Cut(plate, beadCavity).Shape();

  // Open Louver at (95..135, 55..70): raised hood + open front throat slot cutting completely through Z=-1..+3!
  TopoDS_Shape louverOuter = BRepPrimAPI_MakeBox(gp_Pnt(95.0, 55.0, 2.0), 40.0, 14.0, 4.5).Shape();
  TopoDS_Shape louverCavity = BRepPrimAPI_MakeBox(gp_Pnt(97.0, 55.0, -0.1), 36.0, 12.0, 4.6).Shape();
  TopoDS_Shape louverOpenSlot = BRepPrimAPI_MakeBox(gp_Pnt(97.0, 52.0, -1.0), 36.0, 4.0, 4.0).Shape();
  plate = BRepAlgoAPI_Fuse(plate, louverOuter).Shape();
  plate = BRepAlgoAPI_Cut(plate, louverCavity).Shape();
  plate = BRepAlgoAPI_Cut(plate, louverOpenSlot).Shape();

  const std::string stepStr = writeShapeToStepBytes(plate);
  maybeExportFixture(fixtureDir, "bead_and_louver.step", stepStr);

  shsp::StepUnfoldRequestDto req;
  req.displayFileName = "bead_and_louver.step";
  const auto bundle = shsp::runShspPipelineFromMemory(
      reinterpret_cast<const uint8_t*>(stepStr.data()), stepStr.size(), req);
  const auto& p = bundle.manifest.uniqueParts[0];
  SHSP_ASSERT(p.unfoldSuccess, "Bead & louver plate must unfold");
  SHSP_ASSERT(p.meta.formingFeatureCount >= 2, "Must detect both bead and louver forming features");
  SHSP_ASSERT(hasWarningCode(p.meta, "FORMING_FEATURE_SUPPRESSED"), "Forming warning expected");
}

void runTest8_ConicalBend(const std::string& fixtureDir) {
  std::cout << "[Test 8] Conical Frustum Sector (STEP_CONE analytical unrolling)...\n";
  // 90-deg conical shell of normal thickness t = 2.0 mm, semi-angle = 45 deg (sin = sqrt(2)/2)
  // Inner cone: R1 = 50, R2 = 90, H = 40 -> slant length = 40 * sqrt(2) = 56.5685 mm!
  const double alpha = 0.25 * M_PI;
  const double t = 2.0;
  const double dRad = t / std::cos(alpha); // Horizontal radial thickness for perpendicular wall t
  TopoDS_Shape outerCone =
      BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 50.0 + dRad, 90.0 + dRad, 40.0, 0.5 * M_PI).Shape();
  TopoDS_Shape innerCone =
      BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 50.0, 90.0, 40.0, 0.5 * M_PI).Shape();
  TopoDS_Shape coneShell = BRepAlgoAPI_Cut(outerCone, innerCone).Shape();

  const std::string stepStr = writeShapeToStepBytes(coneShell);
  maybeExportFixture(fixtureDir, "conical_frustum.step", stepStr);

  const auto manifest = unfoldStepString(stepStr, "conical_frustum.step");
  const auto& p = manifest.uniqueParts[0];
  SHSP_ASSERT(p.unfoldSuccess, "Conical bend must unfold");
  SHSP_ASSERT(!p.meta.bendGroups.empty() && p.meta.bendGroups[0].direction == "STEP_CONE",
              "Conical bend must produce STEP_CONE bend group");
}

void runTest9_CutoutAcrossBend(const std::string& fixtureDir) {
  std::cout << "[Test 9] Cutout Slicing Across 90-deg Bend (1 merged collinear stroke + UV cutout)...\n";
  TopoDS_Shape brk = makeParametricLBracket(60.0, 60.0, 140.0, 2.0, 2.0, 90.0, false);
  // Cut rectangular window Y in [45, 95] right across the bend corner X in [-25, +10], Z in [-5, +25]!
  TopoDS_Shape cutoutBox = BRepPrimAPI_MakeBox(gp_Pnt(-25.0, 45.0, -5.0), 35.0, 50.0, 30.0).Shape();
  TopoDS_Shape cutBrk = BRepAlgoAPI_Cut(brk, cutoutBox).Shape();

  const std::string stepStr = writeShapeToStepBytes(cutBrk);
  maybeExportFixture(fixtureDir, "cutout_across_bend.step", stepStr);

  const auto manifest = unfoldStepString(stepStr, "cutout_across_bend.step");
  const auto& p = manifest.uniqueParts[0];
  SHSP_ASSERT(p.unfoldSuccess, "Cutout-across-bend bracket must unfold");
  SHSP_ASSERT(p.meta.effectiveBendStrokes == 1,
              "Split coaxial bend must merge into 1 stroke, got " + std::to_string(p.meta.effectiveBendStrokes));
  SHSP_ASSERT(std::abs(p.meta.maxBendSpanMm - 140.0) <= 0.5, "Outer bend span must be 140 mm");
  SHSP_ASSERT(std::abs(p.meta.bendGroups[0].activeLengthMm - 90.0) <= 0.5,
              "Active bend length must be 140 - 50 = 90 mm");
  // Expected flat dims: 140.0 x (60 + 60 - 3.4 = 116.60) mm
  SHSP_ASSERT(std::abs(*p.flatWidthMm - 140.0) <= 0.10 && std::abs(*p.flatHeightMm - 116.60) <= 0.12,
              "Cutout-across-bend flat dims mismatch");
}

void runTest10_ClosedWeldedBoxAutoRip(const std::string& fixtureDir) {
  std::cout << "[Test 10] 5-Sided Closed Welded Box (Spanning Tree Auto-Rip Shortest Seams + 0 Overlap)...\n";
  // Outer box: 160 x 120 x 45 mm, wall & bottom thickness t = 2.0 mm (open top at Z = 45)
  TopoDS_Shape outerBox = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), 160.0, 120.0, 45.0).Shape();
  TopoDS_Shape innerVoid = BRepPrimAPI_MakeBox(gp_Pnt(2.0, 2.0, 2.0), 156.0, 116.0, 45.0).Shape();
  TopoDS_Shape weldedBox = BRepAlgoAPI_Cut(outerBox, innerVoid).Shape();

  const std::string stepStr = writeShapeToStepBytes(weldedBox);
  maybeExportFixture(fixtureDir, "closed_box_autorip.step", stepStr);

  const auto manifest = unfoldStepString(stepStr, "closed_box_autorip.step");
  const auto& p = manifest.uniqueParts[0];
  SHSP_ASSERT(p.classification == "folded_sheet" && p.unfoldSuccess, "5-sided box must classify & unfold as folded_sheet");
  SHSP_ASSERT(p.meta.autoRippedSeamCount == 4,
              "5-sided box (F=5, E=8) must auto-rip 4 corner seams, got " + std::to_string(p.meta.autoRippedSeamCount));
  // Must rip the 4 short vertical ~43..45mm corners (~172..180mm total), NOT the 120/160mm bottom edges!
  SHSP_ASSERT(p.meta.autoRippedLengthMm <= 190.0,
              "Must rip shortest vertical corners (<=190mm), got " + std::to_string(p.meta.autoRippedLengthMm));
  SHSP_ASSERT(hasWarningCode(p.meta, "AUTO_RIPPED_CLOSED_CORNER"), "AUTO_RIPPED_CLOSED_CORNER warning required");
  SHSP_ASSERT(p.meta.effectiveBendStrokes == 4, "4 bottom bends must remain active");

  // Expected cross flat dimensions: (160 + 2*45 - 2*3.4 = 243.20) x (120 + 2*45 - 2*3.4 = 203.20) mm!
  SHSP_ASSERT(std::abs(*p.flatWidthMm - 243.20) <= 0.15 && std::abs(*p.flatHeightMm - 203.20) <= 0.15,
              "Unfolded 5-sided box dimensions expected 243.20 x 203.20 mm, got " +
                  std::to_string(*p.flatWidthMm) + " x " + std::to_string(*p.flatHeightMm));
}

void runTest11_DuflouCollisionAndShortFlangeAndHoleNearBend(const std::string& fixtureDir) {
  std::cout << "[Test 11] Deep Narrow U-Channel Collision (Duflou Foil) + Short Flange + Hole Near Bend...\n";
  // Deep narrow U-channel: base = 14 mm, tall walls = 75 mm, len = 100 mm, t = 2.0 mm, rIn = 1.5 mm
  TopoDS_Shape narrowU = makeSymmetricUChannel(14.0, 75.0, 100.0, 2.0, 1.5);
  // Add a hole on left wall very close (1.2 mm) to bottom bend tangent!
  TopoDS_Shape closeHole =
      BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(-10.0, 50.0, 6.5), gp_Dir(1, 0, 0)), 2.0, 10.0).Shape();
  narrowU = BRepAlgoAPI_Cut(narrowU, closeHole).Shape();

  const std::string stepStr = writeShapeToStepBytes(narrowU);
  maybeExportFixture(fixtureDir, "u_channel_collision.step", stepStr);

  const auto manifest = unfoldStepString(stepStr, "u_channel_collision.step");
  const auto& p = manifest.uniqueParts[0];
  SHSP_ASSERT(p.unfoldSuccess, "Narrow U-channel still produces 2D blank");
  SHSP_ASSERT(hasWarningCode(p.meta, "POTENTIAL_PRESS_BRAKE_COLLISION"),
              "Duflou Foil must flag POTENTIAL_PRESS_BRAKE_COLLISION on 14x75mm narrow U-channel!");
  SHSP_ASSERT(hasWarningCode(p.meta, "HOLE_NEAR_BEND_DISTORTION"),
              "Hole 1.2mm from bend tangent must flag HOLE_NEAR_BEND_DISTORTION!");

  // Also check short flange (< 0.5*16 + 4 = 12 mm): 6.5 mm short lip bracket
  TopoDS_Shape shortLip = makeParametricLBracket(60.0, 6.5, 80.0, 2.0, 1.5, 90.0, false);
  const auto mShort = unfoldStepString(writeShapeToStepBytes(shortLip), "short_flange.step");
  SHSP_ASSERT(hasWarningCode(mShort.uniqueParts[0].meta, "FLANGE_SHORTER_THAN_VDIE_MIN"),
              "6.5mm flange on V16 must flag FLANGE_SHORTER_THAN_VDIE_MIN!");
}

void runTest12_ImperialInchUnitScaling(const std::string& fixtureDir) {
  std::cout << "[Test 12] Imperial INCH STEP Unit Scaling (4.0 x 2.0 x 0.07874 in -> 101.6 x 50.8 x 2.0 mm)...\n";
  // Create 101.6 x 50.8 x 2.0 mm box and export with WriteUnit = Inch!
  TopoDS_Shape inchPlate = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), 101.6, 50.8, 2.0).Shape();
  const std::string stepInch = writeShapeToStepBytes(inchPlate, false, UnitsMethods_LengthUnit_Inch);
  maybeExportFixture(fixtureDir, "imperial_inch_plate.step", stepInch);

  const auto manifest = unfoldStepString(stepInch, "imperial_inch_plate.step");
  SHSP_ASSERT(std::abs(manifest.unitScaleToMm - 25.4) <= 0.01,
              "Expected unitScaleToMm == 25.4, got " + std::to_string(manifest.unitScaleToMm));
  const auto& p = manifest.uniqueParts[0];
  SHSP_ASSERT(p.unfoldSuccess && p.classification == "flat_sheet", "Inch flat plate must unfold");
  SHSP_ASSERT(std::abs(*p.flatWidthMm - 101.60) <= 0.05 && std::abs(*p.flatHeightMm - 50.80) <= 0.05,
              "Inch scaling flat dims mismatch");
}

void runTest13_NurbsBsplineBracketRecovery(const std::string& fixtureDir) {
  std::cout << "[Test 13] NURBS/BSpline-Converted 90-deg L-Bracket (Analytical Cylinder Recovery)...\n";
  const TopoDS_Shape analyticBrk = makeParametricLBracket(60.0, 50.0, 140.0, 2.0, 2.0, 90.0, false);
  BRepBuilderAPI_NurbsConvert nurbsConv(analyticBrk, true);
  SHSP_ASSERT(nurbsConv.IsDone(), "BRepBuilderAPI_NurbsConvert failed");
  const std::string stepNurbs = writeShapeToStepBytes(nurbsConv.Shape());
  maybeExportFixture(fixtureDir, "nurbs_l_bracket_90deg.step", stepNurbs);

  const auto manifest = unfoldStepString(stepNurbs, "nurbs_l_bracket_90deg.step");
  SHSP_ASSERT(manifest.uniqueParts.size() == 1, "Expected 1 part for NURBS L-bracket");
  const auto& p = manifest.uniqueParts[0];
  SHSP_ASSERT(p.unfoldSuccess && p.classification == "folded_sheet",
              "NURBS-converted L-bracket must unfold as folded_sheet");
  SHSP_ASSERT(p.meta.effectiveBendStrokes == 1,
              "NURBS L-bracket must recover 1 cylindrical bend stroke, got " +
                  std::to_string(p.meta.effectiveBendStrokes));
  // Expected: 140.0 x (60 + 50 - 3.40 = 106.60) mm
  SHSP_ASSERT(std::abs(*p.flatWidthMm - 140.0) <= 0.10 && std::abs(*p.flatHeightMm - 106.60) <= 0.10,
              "NURBS L-bracket dims expected 140.0 x 106.60 mm, got " +
                  std::to_string(*p.flatWidthMm) + " x " + std::to_string(*p.flatHeightMm));
}

void runTest14_HoleUnderOverhangingHemAndNonConvexCutout(const std::string& fixtureDir) {
  std::cout << "[Test 14] Through-Hole Under Overhanging Hem 180 + Non-Convex L-Cutout on Layer 0...\n";
  // Subtest A: Ø10.0 mm through-hole in bottom leg directly underneath overhanging 28mm Hem 180 lip
  TopoDS_Shape hemWithHole = makeHem180Part(80.0, 28.0, 120.0, 2.0, 1.5);
  TopoDS_Shape bottomHole =
      BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(-14.0, 60.0, -0.5), gp_Dir(0, 0, 1)), 5.0, 3.0).Shape();
  hemWithHole = BRepAlgoAPI_Cut(hemWithHole, bottomHole).Shape();
  const std::string stepHemHole = writeShapeToStepBytes(hemWithHole);
  maybeExportFixture(fixtureDir, "hem_180_overhang_hole.step", stepHemHole);

  shsp::StepUnfoldRequestDto reqA;
  reqA.displayFileName = "hem_180_overhang_hole.step";
  const auto bundleA = shsp::runShspPipelineFromMemory(
      reinterpret_cast<const uint8_t*>(stepHemHole.data()), stepHemHole.size(), reqA);
  const auto& pA = bundleA.manifest.uniqueParts[0];
  SHSP_ASSERT(pA.unfoldSuccess, "Hem with overhanging through-hole must unfold");
  SHSP_ASSERT(pA.meta.formingFeatureCount == 0,
              "Through-hole under overhanging hem must NOT be misclassified as EMBOSS forming feature");
  std::string dxfA;
  for (const auto& f : bundleA.files) {
    if (f.fileName.find(".clean_cut.dxf") != std::string::npos) dxfA = f.textContent;
  }
  SHSP_ASSERT(dxfA.find("\n0\nCIRCLE\n8\n0\n") != std::string::npos &&
                  dxfA.find("\n40\n5.000") != std::string::npos,
              "clean_cut.dxf Layer 0 must preserve Ø10mm (R=5.0) through-hole under overhanging hem!");

  // Subtest B: Non-convex L-shaped cutout whose unweighted vertex mean lies in solid metal
  TopoDS_Shape plate = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), 120.0, 100.0, 2.0).Shape();
  TopoDS_Shape lLegX = BRepPrimAPI_MakeBox(gp_Pnt(20.0, 20.0, -1.0), 65.0, 14.0, 4.0).Shape();
  TopoDS_Shape lLegY = BRepPrimAPI_MakeBox(gp_Pnt(20.0, 20.0, -1.0), 14.0, 65.0, 4.0).Shape();
  plate = BRepAlgoAPI_Cut(plate, lLegX).Shape();
  plate = BRepAlgoAPI_Cut(plate, lLegY).Shape();
  const std::string stepLCut = writeShapeToStepBytes(plate);

  shsp::StepUnfoldRequestDto reqB;
  reqB.displayFileName = "nonconvex_l_cutout.step";
  const auto bundleB = shsp::runShspPipelineFromMemory(
      reinterpret_cast<const uint8_t*>(stepLCut.data()), stepLCut.size(), reqB);
  const auto& pB = bundleB.manifest.uniqueParts[0];
  SHSP_ASSERT(pB.unfoldSuccess && pB.meta.formingFeatureCount == 0,
              "Non-convex L-cutout must NOT be suppressed as EMBOSS forming feature");
  std::string dxfB;
  for (const auto& f : bundleB.files) {
    if (f.fileName.find(".clean_cut.dxf") != std::string::npos) dxfB = f.textContent;
  }
  size_t polyCount = 0;
  size_t pos = 0;
  while ((pos = dxfB.find("\n0\nLWPOLYLINE\n8\n0\n", pos)) != std::string::npos) {
    ++polyCount;
    pos += 15;
  }
  SHSP_ASSERT(polyCount == 2,
              "clean_cut.dxf must contain both outer contour and L-cutout LWPOLYLINE on Layer 0, got " +
                  std::to_string(polyCount));
}

void runTest15_MixedPlanarConicalBendAndSeamlessConeTube(const std::string& fixtureDir) {
  std::cout << "[Test 15] Mixed Planar + Conical Bend + Planar (<=10 deg/bump) & 360-deg Seamless Cone Tube...\n";
  // Subtest A: 90-deg conical bend (semi-angle 20 deg, slant 50 mm, R0=30 mm, t=2 mm) + two 45mm tangent wings
  const double alpha = 20.0 * (M_PI / 180.0);
  const double slant = 50.0;
  const double r0 = 30.0;
  const double t = 2.0;
  const gp_Vec uSlant(std::sin(alpha), 0.0, std::cos(alpha));
  const gp_Vec nOut(std::cos(alpha), 0.0, -std::sin(alpha));

  const gp_Pnt a0(r0, 0.0, 0.0);
  const gp_Pnt a1 = a0.Translated(uSlant * slant);
  const gp_Pnt b1 = a1.Translated(nOut * t);
  const gp_Pnt b0 = a0.Translated(nOut * t);

  BRepBuilderAPI_MakeWire mwStart;
  mwStart.Add(BRepBuilderAPI_MakeEdge(a0, a1));
  mwStart.Add(BRepBuilderAPI_MakeEdge(a1, b1));
  mwStart.Add(BRepBuilderAPI_MakeEdge(b1, b0));
  mwStart.Add(BRepBuilderAPI_MakeEdge(b0, a0));
  TopoDS_Face startProfile = BRepBuilderAPI_MakeFace(mwStart.Wire(), true);

  TopoDS_Shape coneSector =
      BRepPrimAPI_MakeRevol(startProfile, gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 0.5 * M_PI).Shape();
  TopoDS_Shape wing1 = BRepPrimAPI_MakePrism(startProfile, gp_Vec(0.0, -45.0, 0.0)).Shape();

  gp_Trsf rot90;
  rot90.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 0.5 * M_PI);
  TopoDS_Shape endProfile = BRepBuilderAPI_Transform(startProfile, rot90, true).Shape();
  TopoDS_Shape wing2 = BRepPrimAPI_MakePrism(endProfile, gp_Vec(-45.0, 0.0, 0.0)).Shape();

  TopoDS_Shape mixedCone = BRepAlgoAPI_Fuse(wing1, coneSector).Shape();
  mixedCone = BRepAlgoAPI_Fuse(mixedCone, wing2).Shape();
  const std::string stepMixed = writeShapeToStepBytes(mixedCone);
  maybeExportFixture(fixtureDir, "planar_cone_planar.step", stepMixed);

  const auto mMixed = unfoldStepString(stepMixed, "planar_cone_planar.step");
  const auto& pMixed = mMixed.uniqueParts[0];
  SHSP_ASSERT(pMixed.unfoldSuccess && pMixed.classification == "folded_sheet",
              "Mixed Planar + Cone + Planar must unfold as folded_sheet");
  SHSP_ASSERT(!pMixed.meta.bendGroups.empty() && pMixed.meta.bendGroups[0].direction == "STEP_CONE",
              "Mixed conical bend must emit STEP_CONE group");
  SHSP_ASSERT(pMixed.meta.bendGroups[0].strokesCount >= 9,
              "90-deg cone at <=10 deg/step must emit >= 9 bump strokes, got " +
                  std::to_string(pMixed.meta.bendGroups[0].strokesCount));
  SHSP_ASSERT(pMixed.meta.netAreaMm2 >= 7200.0,
              "Unfolded blank must preserve both planar wings + cone sector (>=7200 mm2), got " +
                  std::to_string(pMixed.meta.netAreaMm2));

  // Subtest B: Seamless 360-deg closed hollow frustum cone -> closed_tube_or_profile
  TopoDS_Shape fullOuterCone =
      BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 42.0, 62.0, 50.0).Shape();
  TopoDS_Shape fullInnerCone =
      BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 40.0, 60.0, 50.0).Shape();
  TopoDS_Shape closedConeTube = BRepAlgoAPI_Cut(fullOuterCone, fullInnerCone).Shape();
  const auto mTube = unfoldStepString(writeShapeToStepBytes(closedConeTube), "seamless_cone_tube.step");
  SHSP_ASSERT(mTube.uniqueParts[0].classification == "closed_tube_or_profile" &&
                  !mTube.uniqueParts[0].unfoldSuccess,
              "360-deg seamless closed cone must classify as closed_tube_or_profile");
}

void runTest16_BlockedCollinearTabsAndDisjointOffsetTabs(const std::string& fixtureDir) {
  std::cout << "[Test 16] Blocked Collinear Tabs (3 strokes) & Disjoint Offset UP/DOWN Tabs (0 false DFM)...\n";
  // Subtest A: Two collinear UP end tabs at Y in [0,35] & [165,200] blocked by a protruding middle tongue+flange Y in [75,125]
  TopoDS_Shape endTabsPart = makeParametricLBracket(100.0, 28.0, 200.0, 2.0, 1.5, 90.0, false);
  TopoDS_Shape gapCut = BRepPrimAPI_MakeBox(gp_Pnt(-4.0, 35.0, -5.0), 10.0, 130.0, 40.0).Shape();
  endTabsPart = BRepAlgoAPI_Cut(endTabsPart, gapCut).Shape();

  // Protruding middle tongue + bent flange crossing right through the punch gap at Y in [75, 125]
  TopoDS_Shape midBrk = makeParametricLBracket(45.0, 28.0, 50.0, 2.0, 1.5, 90.0, false);
  gp_Trsf shiftMid;
  shiftMid.SetTranslation(gp_Vec(35.0, 75.0, 0.0));
  midBrk = BRepBuilderAPI_Transform(midBrk, shiftMid, true).Shape();
  endTabsPart = BRepAlgoAPI_Fuse(endTabsPart, midBrk).Shape();

  const auto mBlocked = unfoldStepString(writeShapeToStepBytes(endTabsPart), "blocked_collinear_tabs.step");
  const auto& pBlocked = mBlocked.uniqueParts[0];
  SHSP_ASSERT(pBlocked.unfoldSuccess, "Blocked collinear tabs part must unfold");
  SHSP_ASSERT(pBlocked.meta.effectiveBendStrokes == 3,
              "Collinear end tabs obstructed by middle tongue must NOT merge (expected 3 strokes, got " +
                  std::to_string(pBlocked.meta.effectiveBendStrokes) + ")");

  // Subtest B: Laterally disjoint UP tab (Y in [0,40], X=0) and DOWN tab (Y in [160,200], X=-2)
  TopoDS_Shape basePlate = BRepPrimAPI_MakeBox(gp_Pnt(-80.0, 0.0, 0.0), 65.0, 200.0, 2.0).Shape();
  TopoDS_Shape leftUpTab = makeParametricLBracket(25.0, 26.0, 40.0, 2.0, 1.5, 90.0, false);
  TopoDS_Shape rightDownTab = makeParametricLBracket(23.0, 26.0, 40.0, 2.0, 1.5, 90.0, false);
  gp_Trsf rotX180;
  rotX180.SetRotation(gp_Ax1(gp_Pnt(0.0, 20.0, 1.0), gp_Dir(1, 0, 0)), M_PI);
  gp_Trsf shiftRight;
  shiftRight.SetTranslation(gp_Vec(-2.0, 160.0, 0.0));
  rightDownTab = BRepBuilderAPI_Transform(rightDownTab, rotX180, true).Shape();
  rightDownTab = BRepBuilderAPI_Transform(rightDownTab, shiftRight, true).Shape();

  TopoDS_Shape disjointPart = BRepAlgoAPI_Fuse(basePlate, leftUpTab).Shape();
  disjointPart = BRepAlgoAPI_Fuse(disjointPart, rightDownTab).Shape();
  const auto mDisjoint = unfoldStepString(writeShapeToStepBytes(disjointPart), "disjoint_up_down_tabs.step");
  const auto& pDisjoint = mDisjoint.uniqueParts[0];
  SHSP_ASSERT(pDisjoint.unfoldSuccess, "Disjoint UP/DOWN tabs must unfold");
  SHSP_ASSERT(!hasWarningCode(pDisjoint.meta, "JOGGLE_OFFSET_TOOLING_REQUIRED"),
              "Laterally disjoint UP/DOWN tabs must NOT trigger false JOGGLE_OFFSET_TOOLING_REQUIRED");
  SHSP_ASSERT(!hasWarningCode(pDisjoint.meta, "POTENTIAL_PRESS_BRAKE_COLLISION"),
              "Laterally disjoint UP/DOWN tabs must NOT trigger false POTENTIAL_PRESS_BRAKE_COLLISION");
}

void runTest17_RotatedMinimumObbGlbRipHighlightAndUnicodePath(const std::string& fixtureDir) {
  std::cout << "[Test 17] 35-deg Rotated Plate Minimum OBB + GLB AUTO_RIP_SEAM + Vietnamese UTF-8 Path...\n";
  // Subtest A: 100 x 50 x 2.0 mm plate rotated 35 deg around Z and 20 deg around X
  TopoDS_Shape plate = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), 100.0, 50.0, 2.0).Shape();
  gp_Trsf rotZ, rotX;
  rotZ.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 35.0 * (M_PI / 180.0));
  rotX.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0)), 20.0 * (M_PI / 180.0));
  plate = BRepBuilderAPI_Transform(plate, rotZ, true).Shape();
  plate = BRepBuilderAPI_Transform(plate, rotX, true).Shape();
  const std::string stepRot = writeShapeToStepBytes(plate);
  maybeExportFixture(fixtureDir, "rotated_plate_35deg.step", stepRot);

  for (bool grainLock : {false, true}) {
    shsp::StepUnfoldRequestDto req;
    req.displayFileName = "rotated_plate_35deg.step";
    req.hasDirectionalSurface = grainLock;
    const auto bundle = shsp::runShspPipelineFromMemory(
        reinterpret_cast<const uint8_t*>(stepRot.data()), stepRot.size(), req);
    const auto& p = bundle.manifest.uniqueParts[0];
    SHSP_ASSERT(p.unfoldSuccess, "Rotated plate must unfold");
    SHSP_ASSERT(std::abs(*p.flatWidthMm - 100.0) <= 0.05 && std::abs(*p.flatHeightMm - 50.0) <= 0.05,
                "Minimum OBB expected 100.0 x 50.0 mm (grainLock=" + std::to_string(grainLock) + "), got " +
                    std::to_string(*p.flatWidthMm) + " x " + std::to_string(*p.flatHeightMm));
  }

  // Subtest B: Verify 5-sided closed welded box exports AUTO_RIP_SEAM in binary .glb and #f43f5e in SVG thumb
  TopoDS_Shape outerBox = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), 160.0, 120.0, 45.0).Shape();
  TopoDS_Shape innerVoid = BRepPrimAPI_MakeBox(gp_Pnt(2.0, 2.0, 2.0), 156.0, 116.0, 45.0).Shape();
  TopoDS_Shape weldedBox = BRepAlgoAPI_Cut(outerBox, innerVoid).Shape();
  const std::string stepBox = writeShapeToStepBytes(weldedBox);
  shsp::StepUnfoldRequestDto reqBox;
  reqBox.displayFileName = "closed_box_glb.step";
  const auto bundleBox = shsp::runShspPipelineFromMemory(
      reinterpret_cast<const uint8_t*>(stepBox.data()), stepBox.size(), reqBox);
  const auto& pBox = bundleBox.manifest.uniqueParts[0];
  const std::string thumbUrl = pBox.meta.isometricThumbDataUrl.value_or("");
  const std::string b64Prefix = "data:image/svg+xml;base64,";
  SHSP_ASSERT(thumbUrl.rfind(b64Prefix, 0) == 0, "SVG thumbnail must start with data:image/svg+xml;base64,");
  auto decodeB64 = [](const std::string& b64) {
    static const std::string chars =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string out;
    int val = 0, valb = -8;
    for (unsigned char c : b64) {
      if (c == '=') break;
      const auto idx = chars.find(static_cast<char>(c));
      if (idx == std::string::npos) continue;
      val = (val << 6) + static_cast<int>(idx);
      valb += 6;
      if (valb >= 0) {
        out.push_back(static_cast<char>((val >> valb) & 0xFF));
        valb -= 8;
      }
    }
    return out;
  };
  const std::string decodedSvg = decodeB64(thumbUrl.substr(b64Prefix.size()));
  SHSP_ASSERT(decodedSvg.find("#f43f5e") != std::string::npos,
              "Decoded isometric SVG thumbnail must highlight auto-ripped weld seams in #f43f5e!");
  std::string glbAscii;
  for (const auto& f : bundleBox.files) {
    if (f.fileName.find(".preview.glb") != std::string::npos) {
      glbAscii.assign(reinterpret_cast<const char*>(f.binaryContent.data()), f.binaryContent.size());
    }
  }
  SHSP_ASSERT(glbAscii.find("AUTO_RIP_SEAM") != std::string::npos,
              "Binary preview.glb JSON chunk must include AUTO_RIP_SEAM highlight material!");

  // Subtest C: Vietnamese UTF-8 STEP file & output directory round-trip on disk
  const std::string utf8BaseDir =
      shsp::pathToUtf8(std::filesystem::temp_directory_path()) + "/scq_utf8_bench_Tủ_điện_VN";
  const std::string utf8StepPath = utf8BaseDir + "/Vách_trái_90độ.step";
  const std::string utf8OutDir = utf8BaseDir + "/out_phôi_2D";
  std::filesystem::create_directories(shsp::pathFromUtf8(utf8BaseDir));
  {
    std::ofstream ofs(shsp::pathFromUtf8(utf8StepPath), std::ios::binary);
    ofs.write(stepRot.data(), static_cast<std::streamsize>(stepRot.size()));
  }
  shsp::StepUnfoldRequestDto reqUtf8;
  reqUtf8.requestId = "utf8-bench";
  reqUtf8.stepFilePath = utf8StepPath;
  reqUtf8.displayFileName = "Vách_trái_90độ.step";
  const auto mUtf8 = shsp::runShspPipelineToDirectory(reqUtf8, utf8OutDir);
  SHSP_ASSERT(mUtf8.uniqueParts.size() == 1 && mUtf8.uniqueParts[0].unfoldSuccess,
              "Vietnamese UTF-8 path round-trip must succeed");
  SHSP_ASSERT(std::filesystem::exists(shsp::pathFromUtf8(*mUtf8.uniqueParts[0].cleanCutDxfPath)),
              "Clean cut DXF on Vietnamese UTF-8 path must exist on disk");
}

void runTest18_Hem180LongLegZeroAutoRip(const std::string& fixtureDir) {
  std::cout << "[Test 18] Hem 180 deg with Long Leg (L1 > W) + Louver -> 0 Fake Auto-Rip & Exact Flat Dims...\n";
  // Subtest A: outerLeg1 = 280 > widthY = 220, outerHemLip = 18, t = 2.0, rIn = 0.5
  // Expected flat dims = (280 + 18 - 1.6*2.0 = 294.80) x 220.00 mm, autoRippedSeamCount == 0!
  TopoDS_Shape door = makeHem180Part(280.0, 18.0, 220.0, 2.0, 0.5);
  // Add rectangular HMI window cutout + open Louver on the main door panel
  TopoDS_Shape winCut = BRepPrimAPI_MakeBox(gp_Pnt(-210.0, 70.0, -5.0), 70.0, 50.0, 12.0).Shape();
  door = BRepAlgoAPI_Cut(door, winCut).Shape();
  TopoDS_Shape louverOuter = BRepPrimAPI_MakeBox(gp_Pnt(-115.0, 40.0, 2.0), 40.0, 14.0, 4.5).Shape();
  TopoDS_Shape louverCavity = BRepPrimAPI_MakeBox(gp_Pnt(-113.0, 40.0, -0.1), 36.0, 12.0, 4.6).Shape();
  TopoDS_Shape louverSlot = BRepPrimAPI_MakeBox(gp_Pnt(-113.0, 37.0, -1.0), 36.0, 4.0, 4.0).Shape();
  door = BRepAlgoAPI_Fuse(door, louverOuter).Shape();
  door = BRepAlgoAPI_Cut(door, louverCavity).Shape();
  door = BRepAlgoAPI_Cut(door, louverSlot).Shape();

  const std::string stepLongHem = writeShapeToStepBytes(door);
  maybeExportFixture(fixtureDir, "hem_180_long_leg_louver.step", stepLongHem);

  shsp::StepUnfoldRequestDto reqA;
  reqA.displayFileName = "hem_180_long_leg_louver.step";
  const auto bundleA = shsp::runShspPipelineFromMemory(
      reinterpret_cast<const uint8_t*>(stepLongHem.data()), stepLongHem.size(), reqA);
  SHSP_ASSERT(bundleA.manifest.uniqueParts.size() == 1, "Expected 1 part for long-leg Hem 180");
  const auto& pA = bundleA.manifest.uniqueParts[0];
  SHSP_ASSERT(pA.unfoldSuccess, "Long-leg Hem 180 + Louver must unfold");
  SHSP_ASSERT(pA.meta.autoRippedSeamCount == 0,
              "Hem 180 side end-caps must NOT spawn fake AUTO-RIP seams! Got " +
                  std::to_string(pA.meta.autoRippedSeamCount));
  SHSP_ASSERT(pA.meta.effectiveBendStrokes == 2,
              "Hem 180 must count as 2 strokes, got " + std::to_string(pA.meta.effectiveBendStrokes));
  SHSP_ASSERT(pA.meta.formingFeatureCount >= 1, "Open Louver must be detected as forming feature");
  SHSP_ASSERT(std::abs(*pA.flatWidthMm - 294.80) <= 0.15 && std::abs(*pA.flatHeightMm - 220.00) <= 0.15,
              "Long-leg Hem 180 flat dims expected 294.80 x 220.00 mm, got " +
                  std::to_string(*pA.flatWidthMm) + " x " + std::to_string(*pA.flatHeightMm));
  for (const auto& f : bundleA.files) {
    if (f.fileName.find(".annotated.dxf") != std::string::npos) {
      SHSP_ASSERT(f.textContent.find("AUTO-RIP") == std::string::npos,
                  "Hem 180 annotated DXF must NOT contain stray AUTO-RIP forming marks!");
    }
  }

  // Subtest B: widthY = 300 > outerLeg1 = 220 -> also 0 auto-rip, exact 300.00 x 234.80 mm
  TopoDS_Shape wideHem = makeHem180Part(220.0, 18.0, 300.0, 2.0, 0.5);
  const auto mB = unfoldStepString(writeShapeToStepBytes(wideHem), "hem_180_wide.step");
  const auto& pB = mB.uniqueParts[0];
  SHSP_ASSERT(pB.unfoldSuccess, "Wide Hem 180 must unfold");
  SHSP_ASSERT(pB.meta.autoRippedSeamCount == 0,
              "Wide Hem 180 must have 0 auto-rip seams, got " + std::to_string(pB.meta.autoRippedSeamCount));
  SHSP_ASSERT(std::abs(*pB.flatWidthMm - 300.00) <= 0.15 && std::abs(*pB.flatHeightMm - 234.80) <= 0.15,
              "Wide Hem 180 flat dims expected 300.00 x 234.80 mm, got " +
                  std::to_string(*pB.flatWidthMm) + " x " + std::to_string(*pB.flatHeightMm));
}

} // namespace

int main(int argc, char* argv[]) {
  std::string exportFixturesDir;
  for (int i = 1; i < argc; ++i) {
    const std::string arg = argv[i];
    if (arg == "--export-fixtures" && i + 1 < argc) {
      exportFixturesDir = argv[++i];
    }
  }

  try {
    std::cout << "=== Running SmartCut SHSP C++20 9-Stage Benchmark & Edge-Case Suite ===\n";
    runTest1_AngleAccuracySweep(exportFixturesDir);
    runTest2_MultiLevelAssemblyMirrorHardwareTube(exportFixturesDir);
    runTest3_MultiBodyCompound(exportFixturesDir);
    runTest4_SharpZeroRadiusBothVariants(exportFixturesDir);
    runTest5_CountersinkMinDiameter(exportFixturesDir);
    runTest6_Hem180(exportFixturesDir);
    runTest7_BeadAndLouverCwefCbef(exportFixturesDir);
    runTest8_ConicalBend(exportFixturesDir);
    runTest9_CutoutAcrossBend(exportFixturesDir);
    runTest10_ClosedWeldedBoxAutoRip(exportFixturesDir);
    runTest11_DuflouCollisionAndShortFlangeAndHoleNearBend(exportFixturesDir);
    runTest12_ImperialInchUnitScaling(exportFixturesDir);
    runTest13_NurbsBsplineBracketRecovery(exportFixturesDir);
    runTest14_HoleUnderOverhangingHemAndNonConvexCutout(exportFixturesDir);
    runTest15_MixedPlanarConicalBendAndSeamlessConeTube(exportFixturesDir);
    runTest16_BlockedCollinearTabsAndDisjointOffsetTabs(exportFixturesDir);
    runTest17_RotatedMinimumObbGlbRipHighlightAndUnicodePath(exportFixturesDir);
    runTest18_Hem180LongLegZeroAutoRip(exportFixturesDir);
    std::cout << "=== ALL 18/18 SHSP C++20 BENCHMARK TESTS PASSED 100%! ===\n";
    return 0;
  } catch (const std::exception& ex) {
    std::cerr << "\n[SHSP TEST FAILURE] " << ex.what() << "\n";
    return 1;
  }
}
