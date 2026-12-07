#include "shsp_stages.hpp"

#include <nlohmann/json.hpp>

#include <BRepAdaptor_Curve.hxx>
#include <BRepBndLib.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <NCollection_IndexedMap.hxx>
#include <Poly_Triangle.hxx>
#include <Poly_Triangulation.hxx>
#include <TopAbs_Orientation.hxx>
#include <TopExp.hxx>
#include <TopLoc_Location.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Face.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstring>
#include <iomanip>
#include <limits>
#include <sstream>

namespace shsp {

namespace {

using json = nlohmann::json;

std::string base64Encode(const uint8_t* data, size_t len) {
  static constexpr char kTable[] =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  out.reserve(((len + 2) / 3) * 4);
  for (size_t i = 0; i < len; i += 3) {
    const uint32_t b0 = data[i];
    const uint32_t b1 = (i + 1 < len) ? data[i + 1] : 0;
    const uint32_t b2 = (i + 2 < len) ? data[i + 2] : 0;
    const uint32_t triple = (b0 << 16) | (b1 << 8) | b2;
    out.push_back(kTable[(triple >> 18) & 0x3F]);
    out.push_back(kTable[(triple >> 12) & 0x3F]);
    out.push_back((i + 1 < len) ? kTable[(triple >> 6) & 0x3F] : '=');
    out.push_back((i + 2 < len) ? kTable[triple & 0x3F] : '=');
  }
  return out;
}

void writeLwPolylineDxf(
    std::ostringstream& out,
    const std::string& layer,
    const std::string& lineType,
    int colorAci,
    const std::vector<Point2D>& pts,
    bool closed) {
  if (pts.size() < 2) return;
  out << "0\nLWPOLYLINE\n"
      << "8\n" << layer << "\n"
      << "6\n" << lineType << "\n"
      << "62\n" << colorAci << "\n"
      << "90\n" << pts.size() << "\n"
      << "70\n" << (closed ? 1 : 0) << "\n";
  for (const auto& p : pts) {
    out << "10\n" << p.x << "\n20\n" << p.y << "\n";
  }
}

void writeLineDxf(
    std::ostringstream& out,
    const std::string& layer,
    const std::string& lineType,
    int colorAci,
    const Point2D& a,
    const Point2D& b) {
  out << "0\nLINE\n"
      << "8\n" << layer << "\n"
      << "6\n" << lineType << "\n"
      << "62\n" << colorAci << "\n"
      << "10\n" << a.x << "\n20\n" << a.y << "\n30\n0.0\n"
      << "11\n" << b.x << "\n21\n" << b.y << "\n31\n0.0\n";
}

void writeCircleDxf(
    std::ostringstream& out,
    const std::string& layer,
    const std::string& lineType,
    int colorAci,
    const Point2D& center,
    double radius) {
  out << "0\nCIRCLE\n"
      << "8\n" << layer << "\n"
      << "6\n" << lineType << "\n"
      << "62\n" << colorAci << "\n"
      << "10\n" << center.x << "\n20\n" << center.y << "\n30\n0.0\n"
      << "40\n" << radius << "\n";
}

void writeTextDxf(
    std::ostringstream& out,
    const std::string& layer,
    int colorAci,
    const Point2D& pos,
    double heightMm,
    double rotDeg,
    const std::string& text) {
  out << "0\nTEXT\n"
      << "8\n" << layer << "\n"
      << "6\nCONTINUOUS\n"
      << "62\n" << colorAci << "\n"
      << "10\n" << pos.x << "\n20\n" << pos.y << "\n30\n0.0\n"
      << "40\n" << heightMm << "\n"
      << "50\n" << rotDeg << "\n"
      << "1\n" << text << "\n";
}

struct MeshTriGroup {
  std::string name;
  std::array<float, 4> baseColor{0.68f, 0.73f, 0.79f, 1.0f};
  std::vector<float> positions; // x,y,z triples
  std::vector<float> normals;   // nx,ny,nz triples
  std::vector<uint32_t> indices;
};

std::vector<MeshTriGroup> extractCategorizedMesh(
    const TopoDS_Shape& shape,
    const Flat2DPartPattern* patternOpt) {
  Bnd_Box bbox;
  BRepBndLib::Add(shape, bbox);
  double diag = 100.0;
  if (!bbox.IsVoid()) {
    double x0 = 0, y0 = 0, z0 = 0, x1 = 0, y1 = 0, z1 = 0;
    bbox.Get(x0, y0, z0, x1, y1, z1);
    diag = std::max(1.0, std::sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0) + (z1 - z0) * (z1 - z0)));
  }

  const double linDefl = std::clamp(0.012 * diag, 0.04, 1.2);
  try {
    BRepMesh_IncrementalMesh mesher(shape, linDefl, false, 0.35, false);
    (void)mesher;
  } catch (...) {
    // Fallback if already meshed
  }

  MeshTriGroup baseGrp{"BASE_SHEET", {0.67f, 0.73f, 0.80f, 1.0f}, {}, {}, {}};
  MeshTriGroup bendGrp{"BEND_ZONE", {0.96f, 0.62f, 0.05f, 1.0f}, {}, {}, {}};
  MeshTriGroup formGrp{"FORMING_ZONE", {0.23f, 0.51f, 0.96f, 1.0f}, {}, {}, {}};
  MeshTriGroup ripGrp{"AUTO_RIP_SEAM", {0.94f, 0.27f, 0.27f, 1.0f}, {}, {}, {}};

  NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> faceMap;
  TopExp::MapShapes(shape, TopAbs_FACE, faceMap);

  for (int fIdx = 1; fIdx <= faceMap.Extent(); ++fIdx) {
    const TopoDS_Face& face = TopoDS::Face(faceMap(fIdx));
    TopLoc_Location loc;
    const occ::handle<Poly_Triangulation> tri = BRep_Tool::Triangulation(face, loc);
    if (tri.IsNull() || tri->NbTriangles() == 0) continue;

    MeshTriGroup* dst = &baseGrp;
    if (patternOpt) {
      if (patternOpt->rippedFaceIndices3D.count(fIdx - 1)) {
        dst = &ripGrp;
      } else if (patternOpt->bendFaceIndices3D.count(fIdx - 1)) {
        dst = &bendGrp;
      } else if (patternOpt->formingFaceIndices3D.count(fIdx - 1)) {
        dst = &formGrp;
      }
    }

    const gp_Trsf trsf = loc.Transformation();
    const bool flipWinding =
        ((face.Orientation() == TopAbs_REVERSED) != trsf.IsNegative());

    const int nbTri = tri->NbTriangles();
    for (int t = 1; t <= nbTri; ++t) {
      int n1 = 0, n2 = 0, n3 = 0;
      tri->Triangle(t).Get(n1, n2, n3);
      if (flipWinding) std::swap(n2, n3);

      const gp_Pnt p1 = tri->Node(n1).Transformed(trsf);
      const gp_Pnt p2 = tri->Node(n2).Transformed(trsf);
      const gp_Pnt p3 = tri->Node(n3).Transformed(trsf);

      gp_Vec fn = gp_Vec(p1, p2).Crossed(gp_Vec(p1, p3));
      if (fn.Magnitude() < 1e-12) continue;
      fn.Normalize();

      const uint32_t baseV = static_cast<uint32_t>(dst->positions.size() / 3);
      for (const gp_Pnt& p : {p1, p2, p3}) {
        dst->positions.push_back(static_cast<float>(p.X()));
        dst->positions.push_back(static_cast<float>(p.Y()));
        dst->positions.push_back(static_cast<float>(p.Z()));
        dst->normals.push_back(static_cast<float>(fn.X()));
        dst->normals.push_back(static_cast<float>(fn.Y()));
        dst->normals.push_back(static_cast<float>(fn.Z()));
      }
      dst->indices.push_back(baseV);
      dst->indices.push_back(baseV + 1);
      dst->indices.push_back(baseV + 2);
    }
  }

  // Synthesize visible 3D seam highlight prisms along sharp auto-ripped weld edges
  if (patternOpt && !patternOpt->autoRippedEdges3D.empty()) {
    const double rTube = std::clamp(0.009 * diag, 0.45, 2.2);
    auto appendTri = [&](const gp_Pnt& a, const gp_Pnt& b, const gp_Pnt& c) {
      gp_Vec n = gp_Vec(a, b).Crossed(gp_Vec(a, c));
      if (n.Magnitude() < 1e-12) return;
      n.Normalize();
      const uint32_t baseV = static_cast<uint32_t>(ripGrp.positions.size() / 3);
      for (const gp_Pnt& p : {a, b, c}) {
        ripGrp.positions.push_back(static_cast<float>(p.X()));
        ripGrp.positions.push_back(static_cast<float>(p.Y()));
        ripGrp.positions.push_back(static_cast<float>(p.Z()));
        ripGrp.normals.push_back(static_cast<float>(n.X()));
        ripGrp.normals.push_back(static_cast<float>(n.Y()));
        ripGrp.normals.push_back(static_cast<float>(n.Z()));
      }
      ripGrp.indices.push_back(baseV);
      ripGrp.indices.push_back(baseV + 1);
      ripGrp.indices.push_back(baseV + 2);
    };

    for (const auto& re : patternOpt->autoRippedEdges3D) {
      if (re.IsNull() || BRep_Tool::Degenerated(re)) continue;
      BRepAdaptor_Curve bc(re);
      const gp_Pnt pA = bc.Value(bc.FirstParameter());
      const gp_Pnt pB = bc.Value(bc.LastParameter());
      gp_Vec segVec(pA, pB);
      if (segVec.Magnitude() < 0.5) continue;
      const gp_Dir segDir(segVec);
      gp_Vec ref = (std::abs(segDir.Z()) < 0.85) ? gp_Vec(0, 0, 1) : gp_Vec(1, 0, 0);
      gp_Vec uPerp = (ref - gp_Vec(segDir) * ref.Dot(gp_Vec(segDir))).Normalized();
      gp_Vec vPerp = gp_Vec(segDir).Crossed(uPerp).Normalized();

      const std::array<gp_Vec, 4> offsets = {
          uPerp * rTube, vPerp * rTube, -uPerp * rTube, -vPerp * rTube};
      for (int side = 0; side < 4; ++side) {
        const int nxt = (side + 1) % 4;
        const gp_Pnt a0(pA.XYZ() + offsets[side].XYZ());
        const gp_Pnt a1(pA.XYZ() + offsets[nxt].XYZ());
        const gp_Pnt b0(pB.XYZ() + offsets[side].XYZ());
        const gp_Pnt b1(pB.XYZ() + offsets[nxt].XYZ());
        appendTri(a0, b0, b1);
        appendTri(a0, b1, a1);
      }
    }
  }

  std::vector<MeshTriGroup> groups;
  if (!baseGrp.indices.empty()) groups.push_back(std::move(baseGrp));
  if (!bendGrp.indices.empty()) groups.push_back(std::move(bendGrp));
  if (!formGrp.indices.empty()) groups.push_back(std::move(formGrp));
  if (!ripGrp.indices.empty()) groups.push_back(std::move(ripGrp));
  return groups;
}

json serializeDfmWarning(const StepDfmWarningDto& w) {
  json j = {
      {"code", w.code},
      {"severity", w.severity},
      {"messageVi", w.messageVi},
      {"messageEn", w.messageEn},
  };
  if (!w.relatedFeatureIds.empty()) {
    j["relatedFeatureIds"] = w.relatedFeatureIds;
  }
  return j;
}

json serializeBendGroup(const BendLineGroupMetaDto& b) {
  json segs = json::array();
  for (const auto& s : b.segments2D) {
    segs.push_back({
        {"start", {std::round(s.start.x * 1000.0) / 1000.0, std::round(s.start.y * 1000.0) / 1000.0}},
        {"end", {std::round(s.end.x * 1000.0) / 1000.0, std::round(s.end.y * 1000.0) / 1000.0}},
    });
  }
  return {
      {"groupId", b.groupId},
      {"direction", b.direction},
      {"angleDeg", b.angleDeg},
      {"cadInnerRadiusMm", b.cadInnerRadiusMm},
      {"effectiveInnerRadiusMm", b.effectiveInnerRadiusMm},
      {"activeLengthMm", b.activeLengthMm},
      {"spanLengthMm", b.spanLengthMm},
      {"strokesCount", b.strokesCount},
      {"estimatedTonnage", b.estimatedTonnage},
      {"segments2D", std::move(segs)},
  };
}

json serializeSheetMetalMeta(const SheetMetalPartMetaDto& m) {
  json bgs = json::array();
  for (const auto& b : m.bendGroups) bgs.push_back(serializeBendGroup(b));

  json warns = json::array();
  for (const auto& w : m.dfmWarnings) warns.push_back(serializeDfmWarning(w));

  json j = {
      {"sourceFormat", m.sourceFormat},
      {"classification", m.classification},
      {"detectedThicknessMm", m.detectedThicknessMm},
      {"netAreaMm2", std::round(m.netAreaMm2 * 100.0) / 100.0},
      {"partWeightKg", m.partWeightKg},
      {"chirality", m.chirality},
      {"autoRippedSeamCount", m.autoRippedSeamCount},
      {"autoRippedLengthMm", m.autoRippedLengthMm},
      {"countersinkCount", m.countersinkCount},
      {"formingFeatureCount", m.formingFeatureCount},
      {"bendGroups", std::move(bgs)},
      {"effectiveBendStrokes", m.effectiveBendStrokes},
      {"maxBendSpanMm", m.maxBendSpanMm},
      {"maxRequiredTonnage", m.maxRequiredTonnage},
      {"lockMirrorInNesting", m.lockMirrorInNesting},
      {"dfmWarnings", std::move(warns)},
  };
  if (!m.sourceStepFileName.empty()) j["sourceStepFileName"] = m.sourceStepFileName;
  if (!m.stepSolidId.empty()) j["stepSolidId"] = m.stepSolidId;
  if (!m.canonicalGeometryHash.empty()) j["canonicalGeometryHash"] = m.canonicalGeometryHash;
  if (m.mirrorPartnerFileId.has_value()) j["mirrorPartnerFileId"] = *m.mirrorPartnerFileId;
  if (m.isometricThumbDataUrl.has_value()) j["isometricThumbDataUrl"] = *m.isometricThumbDataUrl;
  return j;
}

json serializePartItem(const StepExtractedPartItemDto& p) {
  json j = {
      {"partId", p.partId},
      {"partName", p.partName},
      {"bomQuantity", p.bomQuantity},
      {"classification", p.classification},
      {"unfoldSuccess", p.unfoldSuccess},
      {"bbox3DMm", {{"x", p.bbox3DMm.x}, {"y", p.bbox3DMm.y}, {"z", p.bbox3DMm.z}}},
      {"meta", serializeSheetMetalMeta(p.meta)},
  };
  if (p.unfoldErrorMessage.has_value()) j["unfoldErrorMessage"] = *p.unfoldErrorMessage;
  if (p.flatWidthMm.has_value()) j["flatWidthMm"] = *p.flatWidthMm;
  if (p.flatHeightMm.has_value()) j["flatHeightMm"] = *p.flatHeightMm;
  if (p.previewMeshGlbPath.has_value()) j["previewMeshGlbPath"] = *p.previewMeshGlbPath;
  if (p.annotatedDxfPath.has_value()) j["annotatedDxfPath"] = *p.annotatedDxfPath;
  if (p.cleanCutDxfPath.has_value()) j["cleanCutDxfPath"] = *p.cleanCutDxfPath;
  return j;
}

json manifestToJsonObject(const StepUnfoldManifestDto& manifest) {
  json parts = json::array();
  for (const auto& p : manifest.uniqueParts) {
    parts.push_back(serializePartItem(p));
  }
  return {
      {"requestId", manifest.requestId},
      {"sourceFileName", manifest.sourceFileName},
      {"unitScaleToMm", manifest.unitScaleToMm},
      {"totalRawOccurrences", manifest.totalRawOccurrences},
      {"uniqueParts", std::move(parts)},
      {"elapsedMs", manifest.elapsedMs},
  };
}

} // namespace

std::string exportFlatPatternDxf(const Flat2DPartPattern& pattern, bool annotatedCypCut) {
  std::ostringstream out;
  out << std::fixed << std::setprecision(6);

  // HEADER (AC1021 UTF-8, Millimeters = 4)
  out << "0\nSECTION\n2\nHEADER\n"
      << "9\n$ACADVER\n1\nAC1021\n"
      << "9\n$INSUNITS\n70\n4\n"
      << "0\nENDSEC\n";

  // TABLES (LTYPE + LAYER)
  out << "0\nSECTION\n2\nTABLES\n"
      << "0\nTABLE\n2\nLTYPE\n70\n3\n"
      << "0\nLTYPE\n2\nCONTINUOUS\n70\n0\n3\nSolid line\n72\n65\n73\n0\n40\n0.0\n"
      << "0\nLTYPE\n2\nDASHED\n70\n0\n3\nDashed __ __\n72\n65\n73\n2\n40\n6.0\n49\n4.0\n49\n-2.0\n"
      << "0\nLTYPE\n2\nDASHDOT\n70\n0\n3\nDash dot _ . _\n72\n65\n73\n4\n40\n8.0\n49\n4.0\n49\n-1.5\n49\n1.0\n49\n-1.5\n"
      << "0\nENDTAB\n";

  const int layerCount = annotatedCypCut ? 6 : 1;
  out << "0\nTABLE\n2\nLAYER\n70\n" << layerCount << "\n"
      << "0\nLAYER\n2\n0\n70\n0\n62\n7\n6\nCONTINUOUS\n";
  if (annotatedCypCut) {
    out << "0\nLAYER\n2\nBEND_UP\n70\n0\n62\n2\n6\nDASHED\n"
        << "0\nLAYER\n2\nBEND_DOWN\n70\n0\n62\n3\n6\nDASHDOT\n"
        << "0\nLAYER\n2\nBEND_NOTE\n70\n0\n62\n4\n6\nCONTINUOUS\n"
        << "0\nLAYER\n2\nCOUNTERSINK_MARK\n70\n0\n62\n6\n6\nDASHED\n"
        << "0\nLAYER\n2\nFORMING_MARK\n70\n0\n62\n5\n6\nDASHED\n";
  }
  out << "0\nENDTAB\n0\nENDSEC\n";

  // ENTITIES
  out << "0\nSECTION\n2\nENTITIES\n";

  // Layer 0: Outer loops + Non-circular cutouts + Circular holes (min D) + Open louver slits
  for (const auto& loop : pattern.outerLoops) {
    writeLwPolylineDxf(out, "0", "CONTINUOUS", 7, loop, true);
  }
  for (const auto& hole : pattern.polyHoleLoops) {
    writeLwPolylineDxf(out, "0", "CONTINUOUS", 7, hole, true);
  }
  for (const auto& ch : pattern.circleHoles) {
    writeCircleDxf(out, "0", "CONTINUOUS", 7, ch.center, ch.radiusMm);
  }
  for (const auto& slit : pattern.openCutSlits) {
    writeLineDxf(out, "0", "CONTINUOUS", 7, slit.start, slit.end);
  }

  if (annotatedCypCut) {
    const double noteHeight = std::clamp(0.025 * std::max(pattern.flatHeightMm, 40.0), 2.0, 6.0);

    for (const auto& bg : pattern.bendGroups) {
      const bool isDown = (bg.direction == "DOWN" || bg.direction == "HEM_DOWN");
      const std::string layer = isDown ? "BEND_DOWN" : "BEND_UP";
      const std::string ltype = isDown ? "DASHDOT" : "DASHED";
      const int aci = isDown ? 3 : 2;

      for (const auto& seg : bg.segments2D) {
        writeLineDxf(out, layer, ltype, aci, seg.start, seg.end);
      }

      if (!bg.segments2D.empty()) {
        const auto& s0 = bg.segments2D.front();
        const Point2D mid{0.5 * (s0.start.x + s0.end.x), 0.5 * (s0.start.y + s0.end.y)};
        const double angDeg = std::atan2(s0.end.y - s0.start.y, s0.end.x - s0.start.x) * (180.0 / M_PI);
        std::ostringstream note;
        note << std::fixed << std::setprecision(1)
             << bg.groupId << ": " << bg.direction << " " << bg.angleDeg
             << "d R" << bg.effectiveInnerRadiusMm << " (L=" << bg.spanLengthMm << ")";
        writeTextDxf(out, "BEND_NOTE", 4, mid, noteHeight, angDeg, note.str());
      }
    }

    for (const auto& csk : pattern.countersinkMarks) {
      writeCircleDxf(out, "COUNTERSINK_MARK", "DASHED", 6, csk.center, csk.outerRadiusMm);
      std::ostringstream lbl;
      lbl << std::fixed << std::setprecision(1)
          << "CSK D" << (2.0 * csk.outerRadiusMm) << " (" << (csk.onTopSide ? "TOP" : "BOTTOM") << ")";
      writeTextDxf(
          out, "COUNTERSINK_MARK", 6,
          {csk.center.x + csk.outerRadiusMm + 1.0, csk.center.y},
          noteHeight * 0.85, 0.0, lbl.str());
    }

    for (const auto& fm : pattern.formingMarks) {
      if (fm.outlineLoop.size() == 2) {
        writeLineDxf(out, "FORMING_MARK", "DASHED", 5, fm.outlineLoop[0], fm.outlineLoop[1]);
      } else if (fm.outlineLoop.size() >= 3) {
        writeLwPolylineDxf(out, "FORMING_MARK", "DASHED", 5, fm.outlineLoop, true);
      }
    }
  }

  out << "0\nENDSEC\n0\nEOF\n";
  return out.str();
}

std::vector<uint8_t> exportPartPreviewGlb(
    const TopoDS_Shape& shape,
    const Flat2DPartPattern* patternOpt) {
  const auto groups = extractCategorizedMesh(shape, patternOpt);
  if (groups.empty()) {
    return {};
  }

  std::vector<uint8_t> binChunk;
  json bufferViews = json::array();
  json accessors = json::array();
  json materials = json::array();
  json primitives = json::array();

  auto appendBytesAligned4 = [&](const void* src, size_t byteLen) -> size_t {
    const size_t offset = binChunk.size();
    const auto* ptr = static_cast<const uint8_t*>(src);
    binChunk.insert(binChunk.end(), ptr, ptr + byteLen);
    while (binChunk.size() % 4 != 0) {
      binChunk.push_back(0);
    }
    return offset;
  };

  for (size_t gi = 0; gi < groups.size(); ++gi) {
    const auto& g = groups[gi];
    const size_t vCount = g.positions.size() / 3;
    const size_t iCount = g.indices.size();
    if (vCount == 0 || iCount == 0) continue;

    std::array<float, 3> minP{
        std::numeric_limits<float>::infinity(),
        std::numeric_limits<float>::infinity(),
        std::numeric_limits<float>::infinity()};
    std::array<float, 3> maxP{
        -std::numeric_limits<float>::infinity(),
        -std::numeric_limits<float>::infinity(),
        -std::numeric_limits<float>::infinity()};
    for (size_t v = 0; v < vCount; ++v) {
      for (int c = 0; c < 3; ++c) {
        const float val = g.positions[v * 3 + c];
        minP[c] = std::min(minP[c], val);
        maxP[c] = std::max(maxP[c], val);
      }
    }

    const size_t posByteLen = g.positions.size() * sizeof(float);
    const size_t normByteLen = g.normals.size() * sizeof(float);
    const size_t idxByteLen = g.indices.size() * sizeof(uint32_t);

    const size_t posOff = appendBytesAligned4(g.positions.data(), posByteLen);
    const size_t normOff = appendBytesAligned4(g.normals.data(), normByteLen);
    const size_t idxOff = appendBytesAligned4(g.indices.data(), idxByteLen);

    const int posBv = static_cast<int>(bufferViews.size());
    bufferViews.push_back({{"buffer", 0}, {"byteOffset", posOff}, {"byteLength", posByteLen}, {"target", 34962}});
    const int normBv = static_cast<int>(bufferViews.size());
    bufferViews.push_back({{"buffer", 0}, {"byteOffset", normOff}, {"byteLength", normByteLen}, {"target", 34962}});
    const int idxBv = static_cast<int>(bufferViews.size());
    bufferViews.push_back({{"buffer", 0}, {"byteOffset", idxOff}, {"byteLength", idxByteLen}, {"target", 34963}});

    const int posAcc = static_cast<int>(accessors.size());
    accessors.push_back({
        {"bufferView", posBv},
        {"componentType", 5126},
        {"count", vCount},
        {"type", "VEC3"},
        {"min", {minP[0], minP[1], minP[2]}},
        {"max", {maxP[0], maxP[1], maxP[2]}},
    });
    const int normAcc = static_cast<int>(accessors.size());
    accessors.push_back({
        {"bufferView", normBv},
        {"componentType", 5126},
        {"count", vCount},
        {"type", "VEC3"},
    });
    const int idxAcc = static_cast<int>(accessors.size());
    accessors.push_back({
        {"bufferView", idxBv},
        {"componentType", 5125},
        {"count", iCount},
        {"type", "SCALAR"},
    });

    const int matIdx = static_cast<int>(materials.size());
    materials.push_back({
        {"name", g.name},
        {"doubleSided", true},
        {"pbrMetallicRoughness",
         {
             {"baseColorFactor", {g.baseColor[0], g.baseColor[1], g.baseColor[2], g.baseColor[3]}},
             {"metallicFactor", 0.35},
             {"roughnessFactor", 0.55},
         }},
    });

    primitives.push_back({
        {"attributes", {{"POSITION", posAcc}, {"NORMAL", normAcc}}},
        {"indices", idxAcc},
        {"material", matIdx},
        {"mode", 4},
    });
  }

  json gltf = {
      {"asset", {{"version", "2.0"}, {"generator", "SmartCut SHSP Engine"}}},
      {"scene", 0},
      {"scenes", json::array({{{"nodes", json::array({0})}}})},
      {"nodes", json::array({{{"mesh", 0}}})},
      {"meshes", json::array({{{"name", "PartPreview"}, {"primitives", std::move(primitives)}}})},
      {"materials", std::move(materials)},
      {"accessors", std::move(accessors)},
      {"bufferViews", std::move(bufferViews)},
      {"buffers", json::array({{{"byteLength", binChunk.size()}}})},
  };

  std::string jsonStr = gltf.dump();
  while (jsonStr.size() % 4 != 0) {
    jsonStr.push_back(' ');
  }

  const uint32_t totalBytes =
      static_cast<uint32_t>(12 + 8 + jsonStr.size() + 8 + binChunk.size());
  std::vector<uint8_t> glb(totalBytes, 0);

  auto writeU32 = [&](size_t off, uint32_t val) {
    std::memcpy(glb.data() + off, &val, sizeof(uint32_t));
  };

  writeU32(0, 0x46546C67U); // "glTF"
  writeU32(4, 2U);          // version 2
  writeU32(8, totalBytes);

  writeU32(12, static_cast<uint32_t>(jsonStr.size()));
  writeU32(16, 0x4E4F534AU); // "JSON"
  std::memcpy(glb.data() + 20, jsonStr.data(), jsonStr.size());

  const size_t binHeaderOff = 20 + jsonStr.size();
  writeU32(binHeaderOff, static_cast<uint32_t>(binChunk.size()));
  writeU32(binHeaderOff + 4, 0x004E4942U); // "BIN\0"
  if (!binChunk.empty()) {
    std::memcpy(glb.data() + binHeaderOff + 8, binChunk.data(), binChunk.size());
  }

  return glb;
}

std::string renderIsometricSvgDataUrl(
    const TopoDS_Shape& shape,
    const Flat2DPartPattern* patternOpt) {
  const auto groups = extractCategorizedMesh(shape, patternOpt);
  if (groups.empty()) {
    return {};
  }

  // Standard isometric camera basis:
  // Right = (1/sqrt(2), -1/sqrt(2), 0), Up = (1/sqrt(6), 1/sqrt(6), 2/sqrt(6)), View = (1/sqrt(3), 1/sqrt(3), 1/sqrt(3))
  const double invSqrt2 = 0.70710678118;
  const double invSqrt6 = 0.40824829046;
  const double invSqrt3 = 0.57735026919;

  struct ProjTri {
    double depth = 0.0;
    std::array<Point2D, 3> pts;
    std::string hexFill;
  };
  std::vector<ProjTri> tris;

  double minX = std::numeric_limits<double>::infinity();
  double maxX = -std::numeric_limits<double>::infinity();
  double minY = std::numeric_limits<double>::infinity();
  double maxY = -std::numeric_limits<double>::infinity();

  for (const auto& g : groups) {
    const size_t tCount = g.indices.size() / 3;
    // Downsample if extremely dense (> 1800 tris) to keep data URL compact (< 35 KB)
    const size_t stride = std::max<size_t>(1, tCount / 800);
    for (size_t t = 0; t < tCount; t += stride) {
      const uint32_t i0 = g.indices[t * 3];
      const uint32_t i1 = g.indices[t * 3 + 1];
      const uint32_t i2 = g.indices[t * 3 + 2];

      std::array<Point2D, 3> p2;
      double depthSum = 0.0;
      const uint32_t ids[3] = {i0, i1, i2};
      for (int k = 0; k < 3; ++k) {
        const double x = g.positions[ids[k] * 3];
        const double y = g.positions[ids[k] * 3 + 1];
        const double z = g.positions[ids[k] * 3 + 2];
        const double sx = (x - y) * invSqrt2;
        const double sy = -((x + y) * invSqrt6 + 2.0 * z * invSqrt6);
        const double sz = (x + y + z) * invSqrt3;
        p2[k] = {sx, sy};
        depthSum += sz;
        minX = std::min(minX, sx);
        maxX = std::max(maxX, sx);
        minY = std::min(minY, sy);
        maxY = std::max(maxY, sy);
      }

      const double nx = g.normals[i0 * 3];
      const double ny = g.normals[i0 * 3 + 1];
      const double nz = g.normals[i0 * 3 + 2];
      const double light = std::clamp(0.45 + 0.55 * std::abs(0.45 * nx + 0.35 * ny + 0.82 * nz), 0.30, 1.0);

      const int r = std::clamp(static_cast<int>(std::round(g.baseColor[0] * 255.0 * light)), 0, 255);
      const int gr = std::clamp(static_cast<int>(std::round(g.baseColor[1] * 255.0 * light)), 0, 255);
      const int b = std::clamp(static_cast<int>(std::round(g.baseColor[2] * 255.0 * light)), 0, 255);

      char hex[8];
      std::snprintf(hex, sizeof(hex), "#%02x%02x%02x", r, gr, b);
      tris.push_back({depthSum / 3.0, p2, hex});
    }
  }

  if (tris.empty() || !std::isfinite(minX)) return {};

  std::sort(tris.begin(), tris.end(), [](const ProjTri& a, const ProjTri& b) {
    return a.depth < b.depth;
  });

  const double span = std::max({maxX - minX, maxY - minY, 1.0});
  const double scale = 152.0 / span;
  const double cx = 0.5 * (minX + maxX);
  const double cy = 0.5 * (minY + maxY);

  std::ostringstream svg;
  svg << std::fixed << std::setprecision(1);
  svg << "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"180\" height=\"180\" viewBox=\"0 0 180 180\">"
      << "<rect width=\"180\" height=\"180\" rx=\"10\" fill=\"#f8fafc\"/>";
  for (const auto& tr : tris) {
    svg << "<polygon fill=\"" << tr.hexFill << "\" stroke=\"" << tr.hexFill
        << "\" stroke-width=\"0.4\" points=\"";
    for (int k = 0; k < 3; ++k) {
      if (k > 0) svg << ' ';
      svg << (90.0 + (tr.pts[k].x - cx) * scale) << ',' << (90.0 + (tr.pts[k].y - cy) * scale);
    }
    svg << "\"/>";
  }
  if (patternOpt != nullptr) {
    for (const auto& re : patternOpt->autoRippedEdges3D) {
      if (re.IsNull() || BRep_Tool::Degenerated(re)) continue;
      BRepAdaptor_Curve bc(re);
      const gp_Pnt pA = bc.Value(bc.FirstParameter());
      const gp_Pnt pB = bc.Value(bc.LastParameter());
      const double sx1 = (pA.X() - pA.Y()) * invSqrt2;
      const double sy1 = -((pA.X() + pA.Y()) * invSqrt6 + 2.0 * pA.Z() * invSqrt6);
      const double sx2 = (pB.X() - pB.Y()) * invSqrt2;
      const double sy2 = -((pB.X() + pB.Y()) * invSqrt6 + 2.0 * pB.Z() * invSqrt6);
      svg << "<line x1=\"" << (90.0 + (sx1 - cx) * scale) << "\" y1=\"" << (90.0 + (sy1 - cy) * scale)
          << "\" x2=\"" << (90.0 + (sx2 - cx) * scale) << "\" y2=\"" << (90.0 + (sy2 - cy) * scale)
          << "\" stroke=\"#f43f5e\" stroke-width=\"1.8\" stroke-linecap=\"round\"/>";
    }
  }
  svg << "</svg>";

  const std::string rawSvg = svg.str();
  return "data:image/svg+xml;base64," +
         base64Encode(reinterpret_cast<const uint8_t*>(rawSvg.data()), rawSvg.size());
}

StepUnfoldRequestDto parseRequestJson(const std::string& jsonText) {
  StepUnfoldRequestDto req;
  if (jsonText.empty()) return req;
  const json j = json::parse(jsonText);

  if (j.contains("requestId") && j["requestId"].is_string()) req.requestId = j["requestId"].get<std::string>();
  if (j.contains("stepFilePath") && j["stepFilePath"].is_string()) req.stepFilePath = j["stepFilePath"].get<std::string>();
  if (j.contains("displayFileName") && j["displayFileName"].is_string()) req.displayFileName = j["displayFileName"].get<std::string>();
  if (j.contains("materialGroup") && j["materialGroup"].is_string()) req.materialGroup = j["materialGroup"].get<std::string>();
  if (j.contains("densityKgPerDm3") && j["densityKgPerDm3"].is_number()) req.densityKgPerDm3 = j["densityKgPerDm3"].get<double>();
  if (j.contains("utsMpa") && j["utsMpa"].is_number()) req.utsMpa = j["utsMpa"].get<double>();
  if (j.contains("hasDirectionalSurface") && j["hasDirectionalSurface"].is_boolean()) {
    req.hasDirectionalSurface = j["hasDirectionalSurface"].get<bool>();
  }
  if (j.contains("compensationMode") && j["compensationMode"].is_string()) {
    req.compensationMode = j["compensationMode"].get<std::string>();
  }
  if (j.contains("defaultKFactor") && j["defaultKFactor"].is_number()) {
    req.defaultKFactor = j["defaultKFactor"].get<double>();
  }
  if (j.contains("dxfExportVariant") && j["dxfExportVariant"].is_string()) {
    req.dxfExportVariant = j["dxfExportVariant"].get<std::string>();
  }
  if (j.contains("shopRules") && j["shopRules"].is_array()) {
    for (const auto& item : j["shopRules"]) {
      if (!item.is_object()) continue;
      ShopBendDeductionRuleDto r;
      if (item.contains("materialGroup") && item["materialGroup"].is_string()) {
        r.materialGroup = item["materialGroup"].get<std::string>();
      }
      if (item.contains("thicknessMm") && item["thicknessMm"].is_number()) {
        r.thicknessMm = item["thicknessMm"].get<double>();
      }
      if (item.contains("vDieWidthMm") && item["vDieWidthMm"].is_number()) {
        r.vDieWidthMm = item["vDieWidthMm"].get<double>();
      }
      if (item.contains("bendDeduction90Mm") && item["bendDeduction90Mm"].is_number()) {
        r.bendDeduction90Mm = item["bendDeduction90Mm"].get<double>();
      }
      if (item.contains("hemDeductionMm") && item["hemDeductionMm"].is_number()) {
        r.hemDeductionMm = item["hemDeductionMm"].get<double>();
      }
      req.shopRules.push_back(std::move(r));
    }
  }
  return req;
}

std::string serializeManifestJson(const StepUnfoldManifestDto& manifest) {
  return manifestToJsonObject(manifest).dump(2);
}

std::string serializeMemoryBundleJson(const StepUnfoldMemoryBundle& bundle) {
  json filesArr = json::array();
  for (const auto& f : bundle.files) {
    if (f.isBinary) {
      filesArr.push_back({
          {"name", f.fileName},
          {"binary", true},
          {"data", base64Encode(f.binaryContent.data(), f.binaryContent.size())},
      });
    } else {
      filesArr.push_back({
          {"name", f.fileName},
          {"binary", false},
          {"data", f.textContent},
      });
    }
  }
  json root = {
      {"ok", true},
      {"manifest", manifestToJsonObject(bundle.manifest)},
      {"files", std::move(filesArr)},
  };
  return root.dump();
}

} // namespace shsp
