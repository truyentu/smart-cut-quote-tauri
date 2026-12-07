#include "shsp_stages.hpp"
#include "shsp_utf8_fs.hpp"

#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeSolid.hxx>
#include <BRepBuilderAPI_Sewing.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepCheck_Analyzer.hxx>
#include <BRepGProp.hxx>
#include <BRepLib.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <DESTEP_Parameters.hxx>
#include <GProp_GProps.hxx>
#include <IFSelect_ReturnStatus.hxx>
#include <Interface_EntityIterator.hxx>
#include <NCollection_IndexedDataMap.hxx>
#include <NCollection_List.hxx>
#include <NCollection_Map.hxx>
#include <NCollection_Sequence.hxx>
#include <STEPControl_Reader.hxx>
#include <ShapeFix_Shape.hxx>
#include <ShapeFix_Solid.hxx>
#include <StepBasic_Product.hxx>
#include <StepBasic_ProductDefinition.hxx>
#include <StepBasic_ProductDefinitionFormation.hxx>
#include <StepData_StepModel.hxx>
#include <StepRepr_NextAssemblyUsageOccurrence.hxx>
#include <StepRepr_RepresentationItem.hxx>
#include <TCollection_AsciiString.hxx>
#include <TCollection_HAsciiString.hxx>
#include <TopAbs_ShapeEnum.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Iterator.hxx>
#include <TopoDS_Shell.hxx>
#include <TopoDS_Solid.hxx>
#include <TransferBRep.hxx>
#include <Transfer_TransientProcess.hxx>
#include <UnitsMethods.hxx>
#include <XSControl_TransferReader.hxx>
#include <XSControl_WorkSession.hxx>

#include <algorithm>
#include <cctype>
#include <cmath>
#include <fstream>
#include <sstream>
#include <stdexcept>

namespace shsp {

namespace {

std::string toLowerAscii(std::string s) {
  std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) {
    return static_cast<char>(std::tolower(c));
  });
  return s;
}

std::string trimAscii(const std::string& s) {
  size_t b = 0;
  while (b < s.size() && std::isspace(static_cast<unsigned char>(s[b]))) ++b;
  size_t e = s.size();
  while (e > b && std::isspace(static_cast<unsigned char>(s[e - 1]))) --e;
  return s.substr(b, e - b);
}

bool isMeaningfulStepName(const std::string& raw) {
  const std::string t = toLowerAscii(trimAscii(raw));
  if (t.empty()) return false;
  if (t == "none" || t == "unnamed" || t == "null" || t == "0" || t == "open cascade step translator") {
    return false;
  }
  return true;
}

double resolveUnitScaleFromStepName(const std::string& rawUnitName) {
  const std::string u = toLowerAscii(trimAscii(rawUnitName));
  if (u.empty()) return 1.0;

  UnitsMethods_LengthUnit parsed = UnitsMethods::LengthUnitFromString(rawUnitName.c_str(), false);
  if (parsed != UnitsMethods_LengthUnit_Undefined) {
    double scale = UnitsMethods::GetLengthUnitScale(parsed, UnitsMethods_LengthUnit_Millimeter);
    if (std::isfinite(scale) && scale > 0.0) {
      return scale;
    }
  }

  if (u.find("inch") != std::string::npos || u == "in" || u == "\"") return 25.4;
  if (u.find("foot") != std::string::npos || u.find("feet") != std::string::npos || u == "ft") return 304.8;
  if (u.find("centim") != std::string::npos || u == "cm") return 10.0;
  if (u.find("microm") != std::string::npos || u == "um" || u == "micron") return 0.001;
  if (u.find("millim") != std::string::npos || u == "mm") return 1.0;
  if (u.find("metr") != std::string::npos || u.find("meter") != std::string::npos || u == "m") return 1000.0;
  return 1.0;
}

std::string extractProductName(const occ::handle<StepBasic_ProductDefinition>& pd) {
  if (pd.IsNull()) return {};
  const auto form = pd->Formation();
  if (!form.IsNull()) {
    const auto prod = form->OfProduct();
    if (!prod.IsNull()) {
      if (!prod->Name().IsNull()) {
        std::string n = trimAscii(prod->Name()->ToCString());
        if (isMeaningfulStepName(n)) return n;
      }
      if (!prod->Id().IsNull()) {
        std::string id = trimAscii(prod->Id()->ToCString());
        if (isMeaningfulStepName(id)) return id;
      }
    }
  }
  if (!pd->Id().IsNull()) {
    std::string id = trimAscii(pd->Id()->ToCString());
    if (isMeaningfulStepName(id)) return id;
  }
  return {};
}

using TShapeNameMap = std::unordered_map<const TopoDS_TShape*, std::string>;

void collectShapeEntityNames(STEPControl_Reader& reader, TShapeNameMap& outNames) {
  const auto model = reader.StepModel();
  const auto ws = reader.WS();
  if (model.IsNull() || ws.IsNull()) return;
  const auto tr = ws->TransferReader();
  if (tr.IsNull()) return;
  const auto tp = tr->TransientProcess();
  if (tp.IsNull()) return;

  const int nbEnt = model->NbEntities();
  // First pass: RepresentationItem names (solid-level names inside multi-body parts)
  for (int i = 1; i <= nbEnt; ++i) {
    const auto ent = model->Value(i);
    if (ent.IsNull()) continue;
    if (auto reprItem = occ::down_cast<StepRepr_RepresentationItem>(ent); !reprItem.IsNull()) {
      if (!reprItem->Name().IsNull()) {
        std::string name = trimAscii(reprItem->Name()->ToCString());
        if (isMeaningfulStepName(name)) {
          TopoDS_Shape sh = TransferBRep::ShapeResult(tp, ent);
          if (!sh.IsNull() && !sh.TShape().IsNull()) {
            outNames[sh.TShape().get()] = name;
          }
        }
      }
    }
  }

  // Second pass (higher priority): ProductDefinition & NAUO names
  for (int i = 1; i <= nbEnt; ++i) {
    const auto ent = model->Value(i);
    if (ent.IsNull()) continue;

    if (auto pd = occ::down_cast<StepBasic_ProductDefinition>(ent); !pd.IsNull()) {
      std::string prodName = extractProductName(pd);
      if (isMeaningfulStepName(prodName)) {
        TopoDS_Shape sh = TransferBRep::ShapeResult(tp, ent);
        if (!sh.IsNull() && !sh.TShape().IsNull()) {
          outNames[sh.TShape().get()] = prodName;
        }
      }
    } else if (auto nauo = occ::down_cast<StepRepr_NextAssemblyUsageOccurrence>(ent); !nauo.IsNull()) {
      std::string occName;
      if (auto relatedPd = nauo->RelatedProductDefinition(); !relatedPd.IsNull()) {
        occName = extractProductName(relatedPd);
      }
      if (!isMeaningfulStepName(occName) && !nauo->Name().IsNull()) {
        occName = trimAscii(nauo->Name()->ToCString());
      }
      if (!isMeaningfulStepName(occName) && !nauo->Id().IsNull()) {
        occName = trimAscii(nauo->Id()->ToCString());
      }
      if (isMeaningfulStepName(occName)) {
        TopoDS_Shape sh = TransferBRep::ShapeResult(tp, ent);
        if (!sh.IsNull() && !sh.TShape().IsNull()) {
          outNames[sh.TShape().get()] = occName;
        }
      }
    }
  }
}

bool isShellWatertightClosed(const TopoDS_Shape& shellOrShape) {
  NCollection_IndexedDataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher> edgeFaces;
  TopExp::MapShapesAndAncestors(shellOrShape, TopAbs_EDGE, TopAbs_FACE, edgeFaces);
  if (edgeFaces.Extent() == 0) return false;

  int manifoldEdges = 0;
  for (int i = 1; i <= edgeFaces.Extent(); ++i) {
    const TopoDS_Edge& edge = TopoDS::Edge(edgeFaces.FindKey(i));
    if (BRep_Tool::Degenerated(edge)) continue;
    const int adjCount = edgeFaces(i).Extent();
    if (adjCount < 2) {
      return false; // Free boundary edge -> open shell
    }
    ++manifoldEdges;
  }
  return manifoldEdges > 0;
}

TopoDS_Shape sewAndTryPromoteShellToSolid(const TopoDS_Shape& inputShellOrFaces, bool& outWasSewn, bool& outIsSolid) {
  outWasSewn = false;
  outIsSolid = false;

  TopoDS_Shape working = inputShellOrFaces;
  if (!isShellWatertightClosed(working)) {
    BRepBuilderAPI_Sewing sewer(0.05); // <= 0.05 mm sewing gap tolerance per spec
    sewer.SetNonManifoldMode(false);
    for (TopExp_Explorer ex(working, TopAbs_FACE); ex.More(); ex.Next()) {
      sewer.Add(ex.Current());
    }
    sewer.Perform();
    TopoDS_Shape sewn = sewer.SewedShape();
    if (!sewn.IsNull()) {
      working = sewn;
      outWasSewn = true;
    }
  }

  try {
    occ::handle<ShapeFix_Shape> fixer = new ShapeFix_Shape(working);
    fixer->SetPrecision(1e-3);
    fixer->SetMaxTolerance(0.05);
    fixer->Perform();
    if (!fixer->Shape().IsNull()) {
      working = fixer->Shape();
    }
  } catch (...) {
    // Non-fatal healing fallback
  }

  for (TopExp_Explorer shEx(working, TopAbs_SHELL); shEx.More(); shEx.Next()) {
    const TopoDS_Shell shell = TopoDS::Shell(shEx.Current());
    if (isShellWatertightClosed(shell)) {
      BRepBuilderAPI_MakeSolid mkSolid(shell);
      if (mkSolid.IsDone()) {
        TopoDS_Solid sol = mkSolid.Solid();
        BRepLib::OrientClosedSolid(sol);
        GProp_GProps vp;
        BRepGProp::VolumeProperties(sol, vp);
        if (vp.Mass() < 0.0) {
          sol.Reverse();
        }
        outIsSolid = true;
        return sol;
      }
    }
  }

  return working;
}

TopoDS_Shape materializeLeafTransform(const TopoDS_Shape& localShape, const gp_Trsf& worldTrsf, bool isSolid) {
  // Always strip top-level Location on localShape if we accumulated it in worldTrsf
  TopoDS_Shape cleanLocal = localShape.Located(TopLoc_Location());
  const bool isIdentity =
      worldTrsf.Form() == gp_Identity && !worldTrsf.IsNegative() && std::abs(worldTrsf.ScaleFactor() - 1.0) < 1e-9;

  TopoDS_Shape result = cleanLocal;
  if (!isIdentity) {
    BRepBuilderAPI_Transform xform(cleanLocal, worldTrsf, true);
    if (xform.IsDone()) {
      result = xform.Shape();
    }
  }

  if (isSolid && result.ShapeType() == TopAbs_SOLID) {
    TopoDS_Solid sol = TopoDS::Solid(result);
    BRepLib::OrientClosedSolid(sol);
    GProp_GProps vp;
    BRepGProp::VolumeProperties(sol, vp);
    if (vp.Mass() < 0.0) {
      sol.Reverse();
    }
    result = sol;
  }
  return result;
}

void expandShapeRecursive(
    const TopoDS_Shape& current,
    const gp_Trsf& parentTrsf,
    const std::string& inheritedName,
    const TShapeNameMap& nameMap,
    std::vector<ExpandedRawBody>& outBodies) {
  if (current.IsNull()) return;

  gp_Trsf accumulatedTrsf = parentTrsf;
  if (!current.Location().IsIdentity()) {
    accumulatedTrsf = parentTrsf * current.Location().Transformation();
  }

  std::string currentName = inheritedName;
  if (!current.TShape().IsNull()) {
    auto it = nameMap.find(current.TShape().get());
    if (it != nameMap.end() && isMeaningfulStepName(it->second)) {
      currentName = it->second;
    }
  }

  const TopAbs_ShapeEnum st = current.ShapeType();
  if (st == TopAbs_COMPOUND || st == TopAbs_COMPSOLID) {
    BRep_Builder builder;
    TopoDS_Compound looseFacesCompound;
    builder.MakeCompound(looseFacesCompound);
    int looseFaceCount = 0;

    for (TopoDS_Iterator it(current, true, false); it.More(); it.Next()) {
      const TopoDS_Shape& child = it.Value();
      if (child.IsNull()) continue;
      if (child.ShapeType() == TopAbs_FACE) {
        gp_Trsf faceTrsf = accumulatedTrsf;
        if (!child.Location().IsIdentity()) {
          faceTrsf = accumulatedTrsf * child.Location().Transformation();
        }
        TopoDS_Shape movedFace = materializeLeafTransform(child, faceTrsf, false);
        builder.Add(looseFacesCompound, movedFace);
        ++looseFaceCount;
      } else {
        expandShapeRecursive(child, accumulatedTrsf, currentName, nameMap, outBodies);
      }
    }

    if (looseFaceCount > 0) {
      bool wasSewn = false;
      bool isSolid = false;
      TopoDS_Shape sewnShape = sewAndTryPromoteShellToSolid(looseFacesCompound, wasSewn, isSolid);
      GProp_GProps sp;
      BRepGProp::SurfaceProperties(sewnShape, sp);
      if (sp.Mass() > 1e-3) {
        ExpandedRawBody body;
        body.rawIndex = static_cast<int>(outBodies.size()) + 1;
        body.rawName = isMeaningfulStepName(currentName)
                           ? currentName
                           : ("Part_" + std::to_string(body.rawIndex));
        body.shape = sewnShape;
        body.wasOpenShellSewn = wasSewn;
        body.isClosedSolid = isSolid;
        outBodies.push_back(std::move(body));
      }
    }
    return;
  }

  if (st == TopAbs_SOLID) {
    TopoDS_Shape placed = materializeLeafTransform(current, accumulatedTrsf, true);
    GProp_GProps sp;
    BRepGProp::SurfaceProperties(placed, sp);
    if (sp.Mass() > 1e-3) {
      ExpandedRawBody body;
      body.rawIndex = static_cast<int>(outBodies.size()) + 1;
      body.rawName = isMeaningfulStepName(currentName)
                         ? currentName
                         : ("Part_" + std::to_string(body.rawIndex));
      body.shape = placed;
      body.wasOpenShellSewn = false;
      body.isClosedSolid = true;
      outBodies.push_back(std::move(body));
    }
    return;
  }

  if (st == TopAbs_SHELL) {
    TopoDS_Shape placed = materializeLeafTransform(current, accumulatedTrsf, false);
    bool wasSewn = false;
    bool isSolid = false;
    TopoDS_Shape healed = sewAndTryPromoteShellToSolid(placed, wasSewn, isSolid);
    GProp_GProps sp;
    BRepGProp::SurfaceProperties(healed, sp);
    if (sp.Mass() > 1e-3) {
      ExpandedRawBody body;
      body.rawIndex = static_cast<int>(outBodies.size()) + 1;
      body.rawName = isMeaningfulStepName(currentName)
                         ? currentName
                         : ("Part_" + std::to_string(body.rawIndex));
      body.shape = healed;
      body.wasOpenShellSewn = wasSewn;
      body.isClosedSolid = isSolid;
      outBodies.push_back(std::move(body));
    }
  }
}

Stage1Output executeStage1OnReader(STEPControl_Reader& reader, IFSelect_ReturnStatus readStatus) {
  if (readStatus != IFSelect_RetDone) {
    throw std::runtime_error("STEPControl_Reader failed to parse STEP stream/file (invalid or empty STEP structure).");
  }

  Stage1Output out;
  NCollection_Sequence<TCollection_AsciiString> unitLengths;
  NCollection_Sequence<TCollection_AsciiString> unitAngles;
  NCollection_Sequence<TCollection_AsciiString> unitSolidAngles;
  reader.FileUnits(unitLengths, unitAngles, unitSolidAngles);
  if (!unitLengths.IsEmpty()) {
    out.unitScaleToMm = resolveUnitScaleFromStepName(unitLengths.First().ToCString());
  }

  UnitsMethods::SetCasCadeLengthUnit(1.0, UnitsMethods_LengthUnit_Millimeter);
  reader.SetSystemLengthUnit(1.0);

  const int nbRoots = reader.NbRootsForTransfer();
  if (nbRoots <= 0) {
    throw std::runtime_error("STEP file contains zero transferable geometric roots.");
  }
  reader.TransferRoots();

  TShapeNameMap nameMap;
  collectShapeEntityNames(reader, nameMap);

  const int nbShapes = reader.NbShapes();
  gp_Trsf identityTrsf;
  for (int i = 1; i <= nbShapes; ++i) {
    TopoDS_Shape rootShape = reader.Shape(i);
    if (rootShape.IsNull()) continue;
    expandShapeRecursive(rootShape, identityTrsf, "", nameMap, out.rawBodies);
  }

  if (out.rawBodies.empty()) {
    throw std::runtime_error("STEP file contains no valid 3D solids or surface shells.");
  }

  return out;
}

DESTEP_Parameters buildDefaultStepParams() {
  DESTEP_Parameters params;
  params.ReadProductMode = true;
  params.ReadAssemblyLevel = DESTEP_Parameters::ReadMode_AssemblyLevel_All;
  params.ReadRelationship = true;
  params.ReadShapeAspect = true;
  params.ReadSubshapeNames = true;
  params.ReadName = true;
  params.ReadColor = true;
  params.ReadProps = true;
  params.ReadRootTransformation = true;
  return params;
}

} // namespace

Stage1Output runStage1ReadStream(std::istream& stepStream, const std::string& virtualName) {
  UnitsMethods::SetCasCadeLengthUnit(1.0, UnitsMethods_LengthUnit_Millimeter);
  STEPControl_Reader reader;
  const DESTEP_Parameters params = buildDefaultStepParams();
  // Always pass a clean ASCII stream identifier to OCCT's internal AsciiString key
  (void)virtualName;
  const IFSelect_ReturnStatus status = reader.ReadStream("smartcut_input.step", params, stepStream);
  return executeStage1OnReader(reader, status);
}

Stage1Output runStage1ReadFile(const std::string& filePath) {
#ifdef SHSP_WASM_BUILD
  throw std::runtime_error("Filesystem STEP reader is disabled in WASM build: " + filePath);
#else
  std::ifstream ifs(pathFromUtf8(filePath), std::ios::binary);
  if (!ifs.is_open()) {
    throw std::runtime_error("Unable to open STEP file: " + filePath);
  }
  return runStage1ReadStream(ifs, "smartcut_input.step");
#endif
}

} // namespace shsp
