#include "shsp_stages.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBndLib.hxx>
#include <BRepGProp.hxx>
#include <BRepLProp_SLProps.hxx>
#include <BRepTools.hxx>
#include <BRepTopAdaptor_FClass2d.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <GProp_GProps.hxx>
#include <Geom2d_Curve.hxx>
#include <GeomAbs_CurveType.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <IntCurvesFace_ShapeIntersector.hxx>
#include <NCollection_IndexedDataMap.hxx>
#include <NCollection_IndexedMap.hxx>
#include <NCollection_List.hxx>
#include <TopAbs_Orientation.hxx>
#include <TopAbs_ShapeEnum.hxx>
#include <TopAbs_State.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <gp_Lin.hxx>

#include <algorithm>
#include <cmath>
#include <map>
#include <queue>
#include <unordered_set>

namespace shsp {

namespace {

bool findInteriorSurfacePoint(
    const TopoDS_Face& face,
    const BRepAdaptor_Surface& surf,
    double& outU,
    double& outV,
    gp_Pnt& outPnt,
    gp_Dir& outNormal) {
  double u1 = 0.0, u2 = 0.0, v1 = 0.0, v2 = 0.0;
  BRepTools::UVBounds(face, u1, u2, v1, v2);

  BRepTopAdaptor_FClass2d classifier(face, 1e-4);
  const std::array<std::pair<double, double>, 9> grid = {{
      {0.5, 0.5},
      {0.37, 0.5},
      {0.63, 0.5},
      {0.5, 0.37},
      {0.5, 0.63},
      {0.25, 0.25},
      {0.75, 0.25},
      {0.25, 0.75},
      {0.75, 0.75},
  }};

  auto evalNormalAt = [&](double u, double v, gp_Pnt& p, gp_Dir& n) -> bool {
    BRepLProp_SLProps props(surf, u, v, 1, 1e-6);
    if (!props.IsNormalDefined()) return false;
    p = props.Value();
    n = props.Normal();
    if (face.Orientation() == TopAbs_REVERSED) {
      n.Reverse();
    }
    return true;
  };

  for (const auto& [fu, fv] : grid) {
    const double u = u1 + fu * (u2 - u1);
    const double v = v1 + fv * (v2 - v1);
    const TopAbs_State st = classifier.Perform(gp_Pnt2d(u, v), true);
    if (st == TopAbs_IN) {
      if (evalNormalAt(u, v, outPnt, outNormal)) {
        outU = u;
        outV = v;
        return true;
      }
    }
  }

  // Fallback to UV midpoint
  outU = 0.5 * (u1 + u2);
  outV = 0.5 * (v1 + v2);
  return evalNormalAt(outU, outV, outPnt, outNormal);
}

bool evaluateFaceNormalOnEdgeMidpoint(
    const TopoDS_Edge& edge,
    const TopoDS_Face& face,
    const BRepAdaptor_Surface& surf,
    gp_Pnt& outMidPnt,
    gp_Dir& outOutwardNormal,
    gp_Pnt2d& outUv) {
  double f2d = 0.0, l2d = 0.0;
  occ::handle<Geom2d_Curve> c2d = BRep_Tool::CurveOnSurface(edge, face, f2d, l2d);
  if (!c2d.IsNull()) {
    const double m2d = 0.5 * (f2d + l2d);
    outUv = c2d->Value(m2d);
    BRepLProp_SLProps props(surf, outUv.X(), outUv.Y(), 1, 1e-6);
    if (props.IsNormalDefined()) {
      outMidPnt = props.Value();
      outOutwardNormal = props.Normal();
      if (face.Orientation() == TopAbs_REVERSED) {
        outOutwardNormal.Reverse();
      }
      return true;
    }
  }
  return false;
}

gp_Pnt stepSlightlyIntoFace(
    const TopoDS_Face& face,
    const BRepAdaptor_Surface& surf,
    const gp_Pnt2d& edgeUv,
    const gp_Pnt& edgeMid,
    const gp_Pnt& faceCentroid) {
  double u1 = 0.0, u2 = 0.0, v1 = 0.0, v2 = 0.0;
  BRepTools::UVBounds(face, u1, u2, v1, v2);
  const double du = std::max(1e-4, 0.02 * (u2 - u1));
  const double dv = std::max(1e-4, 0.02 * (v2 - v1));

  BRepTopAdaptor_FClass2d cls(face, 1e-5);
  const std::array<std::pair<double, double>, 8> dirs = {{
      {du, 0}, {-du, 0}, {0, dv}, {0, -dv},
      {du, dv}, {-du, dv}, {du, -dv}, {-du, -dv},
  }};
  for (const auto& [ox, oy] : dirs) {
    gp_Pnt2d cand(edgeUv.X() + ox, edgeUv.Y() + oy);
    if (cls.Perform(cand, true) == TopAbs_IN) {
      gp_Pnt p = surf.Value(cand.X(), cand.Y());
      if (p.Distance(edgeMid) > 1e-5) {
        return p;
      }
    }
  }
  return faceCentroid;
}

bool doPlanesOverlapLaterally(const AagFaceNode& a, const AagFaceNode& b, double thickness) {
  Bnd_Box boxA, boxB;
  BRepBndLib::Add(a.face, boxA);
  BRepBndLib::Add(b.face, boxB);
  if (boxA.IsVoid() || boxB.IsVoid()) return false;
  boxA.Enlarge(thickness + 0.5);
  return !boxA.IsOut(boxB);
}

bool doCylindersOverlap(const AagFaceNode& a, const AagFaceNode& b, double thickness) {
  const gp_Ax1 axA = a.cylinder.Axis();
  const gp_Ax1 axB = b.cylinder.Axis();
  const double cosAng = std::abs(axA.Direction().Dot(axB.Direction()));
  if (cosAng < std::cos(2.0 * M_PI / 180.0)) {
    return false;
  }
  gp_Lin axisLine(axA);
  if (axisLine.Distance(axB.Location()) > 0.25) {
    return false;
  }
  Bnd_Box boxA, boxB;
  BRepBndLib::Add(a.face, boxA);
  BRepBndLib::Add(b.face, boxB);
  boxA.Enlarge(thickness + 0.5);
  return !boxA.IsOut(boxB);
}

} // namespace

DualSkinAnalysisResult runStage3DualSkinAag(const TopoDS_Shape& unifiedShape) {
  DualSkinAnalysisResult res;

  NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> faceMap;
  TopExp::MapShapes(unifiedShape, TopAbs_FACE, faceMap);
  const int nbFaces = faceMap.Extent();
  if (nbFaces == 0) {
    return res;
  }

  res.faces.resize(nbFaces);
  res.faceAdjEdges.resize(nbFaces);

  double totalShapeArea = 0.0;

  for (int i = 1; i <= nbFaces; ++i) {
    AagFaceNode& node = res.faces[i - 1];
    node.faceIdx = i - 1;
    node.face = TopoDS::Face(faceMap(i));

    GProp_GProps fp;
    BRepGProp::SurfaceProperties(node.face, fp);
    node.areaMm2 = std::max(0.0, fp.Mass());
    node.centroid = fp.CentreOfMass();
    totalShapeArea += node.areaMm2;

    BRepAdaptor_Surface surf(node.face, true);
    double uSample = 0.0, vSample = 0.0;
    gp_Pnt pSample;
    findInteriorSurfacePoint(node.face, surf, uSample, vSample, pSample, node.sampleOutwardNormal);

    const GeomAbs_SurfaceType st = surf.GetType();
    if (st == GeomAbs_Plane) {
      node.kind = SurfaceKind::Plane;
      node.plane = surf.Plane();
      // Align plane axis direction with outward solid normal!
      if (node.plane.Axis().Direction().Dot(node.sampleOutwardNormal) < 0.0) {
        node.plane = gp_Pln(node.plane.Location(), node.sampleOutwardNormal);
      }
    } else if (st == GeomAbs_Cylinder) {
      node.kind = SurfaceKind::Cylinder;
      node.cylinder = surf.Cylinder();
      double u1 = 0, u2 = 0, v1 = 0, v2 = 0;
      BRepTools::UVBounds(node.face, u1, u2, v1, v2);
      node.cylinderAngleSpanRad = std::abs(u2 - u1);
    } else if (st == GeomAbs_Cone) {
      node.kind = SurfaceKind::Cone;
      node.cone = surf.Cone();
    } else {
      // Sample principal curvatures to recover NURBS/Extrusion Planes & Cylinders vs doubly-curved Freeform
      double u1 = 0, u2 = 0, v1 = 0, v2 = 0;
      BRepTools::UVBounds(node.face, u1, u2, v1, v2);
      double maxDomK = 0.0, maxMinK = 0.0, maxGauss = 0.0;
      struct CylSample {
        gp_Pnt p;
        gp_Dir nOut;
        gp_Dir ruleDir;
        double radius = 0.0;
      };
      std::vector<CylSample> cylSamples;
      cylSamples.reserve(9);

      for (double fu : {0.25, 0.5, 0.75}) {
        for (double fv : {0.25, 0.5, 0.75}) {
          BRepLProp_SLProps lp(surf, u1 + fu * (u2 - u1), v1 + fv * (v2 - v1), 2, 1e-6);
          if (lp.IsCurvatureDefined() && lp.IsNormalDefined()) {
            const double k1 = std::abs(lp.MaxCurvature());
            const double k2 = std::abs(lp.MinCurvature());
            const double domK = std::max(k1, k2);
            const double subK = std::min(k1, k2);
            maxDomK = std::max(maxDomK, domK);
            maxMinK = std::max(maxMinK, subK);
            maxGauss = std::max(maxGauss, std::abs(lp.GaussianCurvature()));

            if (domK > 1e-4 && subK < 1e-4 && !lp.IsUmbilic()) {
              gp_Dir dMax(1, 0, 0), dMin(0, 1, 0);
              lp.CurvatureDirections(dMax, dMin);
              const gp_Dir ruleD = (k2 <= k1) ? dMin : dMax;
              gp_Dir nOut = lp.Normal();
              if (node.face.Orientation() == TopAbs_REVERSED) {
                nOut.Reverse();
              }
              cylSamples.push_back({lp.Value(), nOut, ruleD, 1.0 / domK});
            }
          }
        }
      }
      node.maxAbsGaussianCurvature = maxGauss;

      bool recoveredAnalytic = false;
      if (maxDomK < 1e-5 && maxMinK < 1e-5) {
        node.kind = SurfaceKind::Plane;
        node.plane = gp_Pln(pSample, node.sampleOutwardNormal);
        recoveredAnalytic = true;
      } else if (maxMinK < 1e-4 && cylSamples.size() >= 6) {
        // Check if single-curved NURBS/Extrusion is an exact circular cylinder (constant R + collinear rulings + fixed axis)
        double rSum = 0.0;
        const gp_Dir refRule = cylSamples.front().ruleDir;
        bool rulingsParallel = true;
        for (const auto& cs : cylSamples) {
          rSum += cs.radius;
          if (std::abs(cs.ruleDir.Dot(refRule)) < 0.999) {
            rulingsParallel = false;
            break;
          }
        }
        const double rMean = rSum / static_cast<double>(cylSamples.size());
        bool radiusUniform = (rMean >= 0.05 && rMean <= 10000.0);
        for (const auto& cs : cylSamples) {
          if (std::abs(cs.radius - rMean) > std::max(0.02, 0.015 * rMean)) {
            radiusUniform = false;
            break;
          }
        }

        if (rulingsParallel && radiusUniform) {
          auto axisLineSpread = [&](double signVal, gp_Pnt& outOrigin) -> double {
            gp_XYZ sumXYZ(0, 0, 0);
            std::vector<gp_Pnt> axisPts;
            axisPts.reserve(cylSamples.size());
            for (const auto& cs : cylSamples) {
              gp_Pnt aPt(cs.p.XYZ() + cs.nOut.XYZ() * (signVal * rMean));
              axisPts.push_back(aPt);
              sumXYZ += aPt.XYZ();
            }
            outOrigin = gp_Pnt(sumXYZ / static_cast<double>(axisPts.size()));
            double maxPerp = 0.0;
            for (const auto& ap : axisPts) {
              const double dPerp = gp_Vec(outOrigin, ap).Crossed(gp_Vec(refRule)).Magnitude();
              maxPerp = std::max(maxPerp, dPerp);
            }
            return maxPerp;
          };

          gp_Pnt origPos, origNeg;
          const double errPos = axisLineSpread(+1.0, origPos);
          const double errNeg = axisLineSpread(-1.0, origNeg);
          const double bestErr = std::min(errPos, errNeg);
          if (bestErr <= std::max(0.03, 0.01 * rMean)) {
            const gp_Pnt bestOrigin = (errPos <= errNeg) ? origPos : origNeg;
            node.kind = SurfaceKind::Cylinder;
            node.cylinder = gp_Cylinder(gp_Ax3(bestOrigin, refRule), rMean);

            // Estimate angular sweep around cylinder axis from boundary edges
            gp_Vec refRad(0, 0, 0);
            gp_Vec perpRad(0, 0, 0);
            bool hasBasis = false;
            double minAng = 0.0, maxAng = 0.0, prevAng = 0.0;
            bool firstPt = true;
            for (TopExp_Explorer eEx(node.face, TopAbs_EDGE); eEx.More(); eEx.Next()) {
              const TopoDS_Edge& ed = TopoDS::Edge(eEx.Current());
              if (BRep_Tool::Degenerated(ed)) continue;
              BRepAdaptor_Curve bc(ed);
              const double pf = bc.FirstParameter();
              const double pl = bc.LastParameter();
              for (int s = 0; s <= 12; ++s) {
                const gp_Pnt bp = bc.Value(pf + (pl - pf) * (static_cast<double>(s) / 12.0));
                const gp_Vec v(bestOrigin, bp);
                const gp_Vec rad = v - gp_Vec(refRule) * v.Dot(gp_Vec(refRule));
                if (rad.Magnitude() < 1e-5) continue;
                if (!hasBasis) {
                  refRad = rad.Normalized();
                  perpRad = gp_Vec(refRule).Crossed(refRad).Normalized();
                  hasBasis = true;
                }
                double ang = std::atan2(rad.Dot(perpRad), rad.Dot(refRad));
                if (firstPt) {
                  prevAng = minAng = maxAng = ang;
                  firstPt = false;
                } else {
                  while (ang - prevAng > M_PI) ang -= 2.0 * M_PI;
                  while (ang - prevAng < -M_PI) ang += 2.0 * M_PI;
                  prevAng = ang;
                  minAng = std::min(minAng, ang);
                  maxAng = std::max(maxAng, ang);
                }
              }
            }
            node.cylinderAngleSpanRad = std::max(0.0, maxAng - minAng);
            recoveredAnalytic = true;
          }
        }
      }

      if (!recoveredAnalytic) {
        if (st == GeomAbs_Torus) {
          node.kind = SurfaceKind::Torus;
        } else if (st == GeomAbs_Sphere) {
          node.kind = SurfaceKind::Sphere;
        } else if (st == GeomAbs_BSplineSurface || st == GeomAbs_BezierSurface) {
          node.kind = SurfaceKind::BSpline;
        } else {
          node.kind = SurfaceKind::Other;
        }
      }
    }
  }

  // Build AAG edges
  NCollection_IndexedDataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher> edgeFaces;
  TopExp::MapShapesAndAncestors(unifiedShape, TopAbs_EDGE, TopAbs_FACE, edgeFaces);

  for (int eIdx = 1; eIdx <= edgeFaces.Extent(); ++eIdx) {
    const TopoDS_Edge& edge = TopoDS::Edge(edgeFaces.FindKey(eIdx));
    if (BRep_Tool::Degenerated(edge)) continue;
    const auto& adjList = edgeFaces(eIdx);
    if (adjList.Extent() != 2) continue;

    const TopoDS_Face& fA = TopoDS::Face(adjList.First());
    const TopoDS_Face& fB = TopoDS::Face(adjList.Last());
    const int idxA = faceMap.FindIndex(fA) - 1;
    const int idxB = faceMap.FindIndex(fB) - 1;
    if (idxA < 0 || idxB < 0 || idxA == idxB) continue;

    AagEdgeLink link;
    link.edgeIdx = static_cast<int>(res.edges.size());
    link.edge = edge;
    link.faceA = idxA;
    link.faceB = idxB;

    GProp_GProps ep;
    BRepGProp::LinearProperties(edge, ep);
    link.lengthMm = std::max(0.0, ep.Mass());

    BRepAdaptor_Curve curve(edge);
    const double cf = curve.FirstParameter();
    const double cl = curve.LastParameter();
    const double cm = 0.5 * (cf + cl);
    gp_Vec tangVec(1, 0, 0);
    curve.D1(cm, link.midpoint, tangVec);
    if (tangVec.Magnitude() > 1e-9) {
      link.tangentDir = gp_Dir(tangVec);
    }
    link.isLinear = (curve.GetType() == GeomAbs_Line);

    BRepAdaptor_Surface surfA(fA, true);
    BRepAdaptor_Surface surfB(fB, true);
    gp_Pnt midA = link.midpoint, midB = link.midpoint;
    gp_Dir nA = res.faces[idxA].sampleOutwardNormal;
    gp_Dir nB = res.faces[idxB].sampleOutwardNormal;
    gp_Pnt2d uvA(0, 0), uvB(0, 0);

    const bool okA = evaluateFaceNormalOnEdgeMidpoint(edge, fA, surfA, midA, nA, uvA);
    const bool okB = evaluateFaceNormalOnEdgeMidpoint(edge, fB, surfB, midB, nB, uvB);

    if (okA && okB) {
      const double dot = std::clamp(nA.Dot(nB), -1.0, 1.0);
      const double angleDeg = std::acos(dot) * (180.0 / M_PI);
      link.deflectionAngleDeg = angleDeg;

      if (angleDeg <= 3.0) {
        link.dihedral = DihedralKind::SmoothG1;
        link.deflectionAngleDeg = 0.0;
      } else if (angleDeg >= 176.5) {
        link.dihedral = DihedralKind::Razor180;
      } else {
        const gp_Pnt pInB = stepSlightlyIntoFace(fB, surfB, uvB, link.midpoint, res.faces[idxB].centroid);
        const gp_Vec vecAToB(link.midpoint, pInB);
        const double proj = vecAToB.Dot(gp_Vec(nA));
        link.dihedral = (proj > 0.0) ? DihedralKind::Concave : DihedralKind::Convex;
      }
    }

    res.faceAdjEdges[idxA].push_back(link.edgeIdx);
    res.faceAdjEdges[idxB].push_back(link.edgeIdx);
    res.edges.push_back(std::move(link));
  }

  // Ray-caster for verifying solid material thickness between opposite faces
  IntCurvesFace_ShapeIntersector rayIntersector;
  rayIntersector.Load(unifiedShape, 1e-3);

  struct ThicknessCandidate {
    int fA = -1;
    int fB = -1;
    double thickness = 0.0;
    double weightArea = 0.0;
  };
  std::vector<ThicknessCandidate> candidates;

  // 1. Planar anti-parallel face pairs verified by inward ray-casting
  for (int i = 0; i < nbFaces; ++i) {
    if (res.faces[i].kind != SurfaceKind::Plane || res.faces[i].areaMm2 < 1.0) continue;
    const gp_Dir& nA = res.faces[i].sampleOutwardNormal;

    for (int j = i + 1; j < nbFaces; ++j) {
      if (res.faces[j].kind != SurfaceKind::Plane || res.faces[j].areaMm2 < 1.0) continue;
      const gp_Dir& nB = res.faces[j].sampleOutwardNormal;
      if (nA.Dot(nB) > -0.996) continue;

      // Signed distance along -nA from fA to fB
      const double dist = gp_Vec(res.faces[j].centroid, res.faces[i].centroid).Dot(gp_Vec(nA));
      if (dist < 0.30 || dist > 25.05) continue;
      if (!doPlanesOverlapLaterally(res.faces[i], res.faces[j], dist)) continue;

      // Verify inward ray from fA hits fB (or vice versa if fA has a hole at its centroid)
      bool rayVerified = false;
      for (int swapTry = 0; swapTry < 2 && !rayVerified; ++swapTry) {
        const int srcIdx = (swapTry == 0) ? i : j;
        const int dstIdx = (swapTry == 0) ? j : i;
        BRepAdaptor_Surface srcSurf(res.faces[srcIdx].face, true);
        double uS = 0, vS = 0;
        gp_Pnt pOrigin;
        gp_Dir nOut;
        if (!findInteriorSurfacePoint(res.faces[srcIdx].face, srcSurf, uS, vS, pOrigin, nOut)) {
          continue;
        }
        gp_Lin inwardRay(pOrigin, nOut.Reversed());
        rayIntersector.Perform(inwardRay, 1e-2, dist + 0.15);
        if (rayIntersector.IsDone() && rayIntersector.NbPnt() > 0) {
          // Find nearest hit with W > 1e-2
          double minW = 1e9;
          TopoDS_Face nearestFace;
          for (int k = 1; k <= rayIntersector.NbPnt(); ++k) {
            const double w = rayIntersector.WParameter(k);
            if (w > 1e-2 && w < minW) {
              minW = w;
              nearestFace = rayIntersector.Face(k);
            }
          }
          if (!nearestFace.IsNull() && nearestFace.IsSame(res.faces[dstIdx].face) &&
              std::abs(minW - dist) <= 0.06) {
            rayVerified = true;
          }
        }
      }

      if (rayVerified) {
        candidates.push_back({i, j, dist, std::min(res.faces[i].areaMm2, res.faces[j].areaMm2)});
      }
    }
  }

  // 2. Coaxial Cylinder / Cone fallback when part has 0 planar faces (e.g. pure cone funnel / rolled shell)
  if (candidates.empty()) {
    for (int i = 0; i < nbFaces; ++i) {
      for (int j = i + 1; j < nbFaces; ++j) {
        if (res.faces[i].kind == SurfaceKind::Cylinder && res.faces[j].kind == SurfaceKind::Cylinder) {
          const double dR = std::abs(res.faces[i].cylinder.Radius() - res.faces[j].cylinder.Radius());
          if (dR >= 0.30 && dR <= 25.05 && doCylindersOverlap(res.faces[i], res.faces[j], dR)) {
            candidates.push_back({i, j, dR, std::min(res.faces[i].areaMm2, res.faces[j].areaMm2)});
          }
        } else if (res.faces[i].kind == SurfaceKind::Cone && res.faces[j].kind == SurfaceKind::Cone) {
          const gp_Cone& cA = res.faces[i].cone;
          const gp_Cone& cB = res.faces[j].cone;
          if (std::abs(std::abs(cA.SemiAngle()) - std::abs(cB.SemiAngle())) <= 0.02 &&
              std::abs(cA.Axis().Direction().Dot(cB.Axis().Direction())) > 0.998 &&
              gp_Lin(cA.Axis()).Distance(cB.Axis().Location()) <= 0.25) {
            // Perpendicular thickness between parallel coaxial cones: |Δz_apex| * sin(semiAngle)
            const double dz = gp_Vec(cA.Apex(), cB.Apex()).Dot(gp_Vec(cA.Axis().Direction()));
            const double dPerp = std::abs(dz) * std::sin(std::abs(cA.SemiAngle()));
            if (dPerp >= 0.30 && dPerp <= 25.05) {
              candidates.push_back({i, j, dPerp, std::min(res.faces[i].areaMm2, res.faces[j].areaMm2)});
            }
          }
        }
      }
    }
  }

  // Check if freeform non-developable dominates even when paired or unpaired
  double highGaussArea = 0.0;
  for (const auto& f : res.faces) {
    if ((f.kind == SurfaceKind::BSpline || f.kind == SurfaceKind::Torus || f.kind == SurfaceKind::Sphere) &&
        f.maxAbsGaussianCurvature > 1e-5 && f.areaMm2 > 25.0) {
      highGaussArea += f.areaMm2;
    }
  }

  if (candidates.empty()) {
    if (highGaussArea > 0.35 * totalShapeArea) {
      res.classification = "freeform_non_developable";
    } else {
      res.classification = "solid_or_hardware";
    }
    return res;
  }

  // Histogram voting (0.05 mm bins) to select dominant nominal sheet thickness t
  std::map<int, double> binWeights;
  std::map<int, double> binWeightedSum;
  for (const auto& c : candidates) {
    const int bin = static_cast<int>(std::llround(c.thickness / 0.05));
    binWeights[bin] += c.weightArea;
    binWeightedSum[bin] += c.thickness * c.weightArea;
  }

  int bestBin = 0;
  double bestBinScore = -1.0;
  for (const auto& [bin, w] : binWeights) {
    // Sum neighboring +-1 bin for boundary robustness
    double neighborhood = w;
    if (binWeights.count(bin - 1)) neighborhood += binWeights[bin - 1];
    if (binWeights.count(bin + 1)) neighborhood += binWeights[bin + 1];
    if (neighborhood > bestBinScore) {
      bestBinScore = neighborhood;
      bestBin = bin;
    }
  }

  double weightedTNum = 0.0;
  double weightedTDen = 0.0;
  for (int b = bestBin - 1; b <= bestBin + 1; ++b) {
    if (binWeights.count(b)) {
      weightedTNum += binWeightedSum[b];
      weightedTDen += binWeights[b];
    }
  }
  const double detectedT = std::round((weightedTNum / std::max(weightedTDen, 1e-9)) * 1000.0) / 1000.0;
  res.detectedThicknessMm = detectedT;
  const double tTol = std::max(0.07, 0.045 * detectedT);

  // Pair all planar, cylindrical, and conical skin faces matching detectedT
  // Sort pairs by largest area first so main flanges pair cleanly before tiny ribs
  struct ScoredPair {
    int a;
    int b;
    double score;
  };
  std::vector<ScoredPair> validPairs;

  for (const auto& c : candidates) {
    if (std::abs(c.thickness - detectedT) <= tTol) {
      validPairs.push_back({c.fA, c.fB, c.weightArea});
    }
  }

  for (int i = 0; i < nbFaces; ++i) {
    for (int j = i + 1; j < nbFaces; ++j) {
      if (res.faces[i].kind == SurfaceKind::Cylinder && res.faces[j].kind == SurfaceKind::Cylinder) {
        const double dR = std::abs(res.faces[i].cylinder.Radius() - res.faces[j].cylinder.Radius());
        if (std::abs(dR - detectedT) <= tTol && doCylindersOverlap(res.faces[i], res.faces[j], detectedT)) {
          validPairs.push_back({i, j, std::min(res.faces[i].areaMm2, res.faces[j].areaMm2)});
        }
      } else if (res.faces[i].kind == SurfaceKind::Cone && res.faces[j].kind == SurfaceKind::Cone) {
        const gp_Cone& cA = res.faces[i].cone;
        const gp_Cone& cB = res.faces[j].cone;
        if (std::abs(std::abs(cA.SemiAngle()) - std::abs(cB.SemiAngle())) <= 0.02 &&
            std::abs(cA.Axis().Direction().Dot(cB.Axis().Direction())) > 0.998 &&
            gp_Lin(cA.Axis()).Distance(cB.Axis().Location()) <= 0.25) {
          const double dz = gp_Vec(cA.Apex(), cB.Apex()).Dot(gp_Vec(cA.Axis().Direction()));
          const double dPerp = std::abs(dz) * std::sin(std::abs(cA.SemiAngle()));
          if (std::abs(dPerp - detectedT) <= tTol) {
            validPairs.push_back({i, j, std::min(res.faces[i].areaMm2, res.faces[j].areaMm2)});
          }
        }
      }
    }
  }

  std::sort(validPairs.begin(), validPairs.end(), [](const ScoredPair& x, const ScoredPair& y) {
    return x.score > y.score;
  });

  for (const auto& sp : validPairs) {
    // Note: in rare cases where one side was unified while the opposite side stayed split into 2 faces
    // (e.g. a pocket or gusset splitting one side), allow many-to-one skin marking while keeping primary opposite!
    if (res.faces[sp.a].oppositeFaceIdx < 0 && res.faces[sp.b].oppositeFaceIdx < 0) {
      res.faces[sp.a].oppositeFaceIdx = sp.b;
      res.faces[sp.b].oppositeFaceIdx = sp.a;
    } else if (res.faces[sp.a].oppositeFaceIdx < 0 && res.faces[sp.b].oppositeFaceIdx >= 0) {
      res.faces[sp.a].oppositeFaceIdx = sp.b;
    } else if (res.faces[sp.b].oppositeFaceIdx < 0 && res.faces[sp.a].oppositeFaceIdx >= 0) {
      res.faces[sp.b].oppositeFaceIdx = sp.a;
    }
  }

  if (validPairs.empty()) {
    res.classification = "solid_or_hardware";
    return res;
  }

  res.seedFaceSkin1 = validPairs.front().a;
  res.seedFaceSkin2 = validPairs.front().b;
  res.faces[res.seedFaceSkin1].skinSide = 1;
  res.faces[res.seedFaceSkin2].skinSide = 2;

  // Also mark outer zero-radius bend cylinders (R_o == t) that connect two paired faces via SmoothG1!
  auto propagateSkins = [&]() {
    std::queue<int> q;
    for (int i = 0; i < nbFaces; ++i) {
      if (res.faces[i].skinSide != 0) q.push(i);
    }

    while (!q.empty()) {
      const int u = q.front();
      q.pop();
      const int sU = res.faces[u].skinSide;

      const int opp = res.faces[u].oppositeFaceIdx;
      if (opp >= 0 && res.faces[opp].skinSide == 0) {
        res.faces[opp].skinSide = 3 - sU;
        q.push(opp);
      }

      for (int eId : res.faceAdjEdges[u]) {
        const auto& edge = res.edges[eId];
        const int v = (edge.faceA == u) ? edge.faceB : edge.faceA;

        // Propagate across SmoothG1 to paired faces OR R_o ≈ t zero-radius outer bend cylinders
        if (edge.dihedral == DihedralKind::SmoothG1) {
          const bool vIsPaired = (res.faces[v].oppositeFaceIdx >= 0);
          const bool vIsZeroInnerRadiusOuterCyl =
              (res.faces[v].kind == SurfaceKind::Cylinder &&
               std::abs(res.faces[v].cylinder.Radius() - detectedT) <= tTol);
          if ((vIsPaired || vIsZeroInnerRadiusOuterCyl) && res.faces[v].skinSide == 0) {
            res.faces[v].skinSide = sU;
            q.push(v);
          }
        } else if (res.faces[v].oppositeFaceIdx >= 0 && res.faces[v].skinSide == 0) {
          // Sharp corner between two paired flanges! Determine consistent side via opposite faces:
          // On a sharp corner (Concave or Convex), two faces sharing a non-rim corner edge belong to the SAME skin
          // if their opposite faces ALSO share a corner edge or lie on the opposite side of the corner!
          const int oppU = res.faces[u].oppositeFaceIdx;
          const int oppV = res.faces[v].oppositeFaceIdx;
          if (oppU >= 0 && oppV >= 0 && oppU != v && oppV != u) {
            // Check if edge length > 1.8 * detectedT (a true bend line, NOT a thickness rim face!)
            if (edge.lengthMm > 1.2 * detectedT) {
              res.faces[v].skinSide = sU;
              q.push(v);
            }
          }
        }
      }
    }
  };

  propagateSkins();

  // Assign any remaining disconnected paired islands (e.g. separated by a forming bead/gusset)
  for (const auto& sp : validPairs) {
    if (res.faces[sp.a].skinSide == 0 && res.faces[sp.b].skinSide == 0) {
      res.faces[sp.a].skinSide = 1;
      res.faces[sp.b].skinSide = 2;
      propagateSkins();
    }
  }

  // [P07] Slyadnev Inner Boundary Inclusion Isolation:
  // Any connected face subgraph of G \ {fA, fB} whose attachment to a larger planar host pair {fA, fB}
  // lies strictly on INNER wires of {fA, fB} (never touching OuterWire(fA) or OuterWire(fB)) is an
  // interior stamped/machined feature (Bead, Louver, Bridge Lance, Emboss, Countersink), even when
  // its stamped walls happen to have thickness t! Demote such interior subgraphs to skinSide = 0.
  {
    std::vector<int> planarHosts;
    for (int i = 0; i < nbFaces; ++i) {
      if (res.faces[i].skinSide == 1 && res.faces[i].kind == SurfaceKind::Plane &&
          res.faces[i].oppositeFaceIdx >= 0) {
        planarHosts.push_back(i);
      }
    }
    std::sort(planarHosts.begin(), planarHosts.end(), [&](int a, int b) {
      return res.faces[a].areaMm2 > res.faces[b].areaMm2;
    });

    for (int fA : planarHosts) {
      if (res.faces[fA].skinSide != 1) continue;
      const int fB = res.faces[fA].oppositeFaceIdx;
      if (fB < 0 || res.faces[fB].skinSide != 2) continue;
      const double hostPairArea = res.faces[fA].areaMm2 + res.faces[fB].areaMm2;

      // Collect all outer-wire TopoDS_Edges of fA and fB
      std::vector<TopoDS_Edge> hostOuterEdges;
      for (int hIdx : {fA, fB}) {
        const TopoDS_Wire ow = BRepTools::OuterWire(res.faces[hIdx].face);
        if (!ow.IsNull()) {
          for (TopExp_Explorer ex(ow, TopAbs_EDGE); ex.More(); ex.Next()) {
            hostOuterEdges.push_back(TopoDS::Edge(ex.Current()));
          }
        }
      }
      auto isHostOuterEdge = [&](const TopoDS_Edge& e) -> bool {
        for (const auto& hoe : hostOuterEdges) {
          if (hoe.IsSame(e)) return true;
        }
        return false;
      };

      std::vector<uint8_t> seenInSub(nbFaces, 0);
      seenInSub[fA] = 1;
      seenInSub[fB] = 1;

      for (int startF = 0; startF < nbFaces; ++startF) {
        if (seenInSub[startF]) continue;
        // Check if startF touches fA or fB along an inner wire edge
        bool touchesHostInner = false;
        for (int eId : res.faceAdjEdges[startF]) {
          const auto& ed = res.edges[eId];
          const int other = (ed.faceA == startF) ? ed.faceB : ed.faceA;
          if ((other == fA || other == fB) && !isHostOuterEdge(ed.edge)) {
            touchesHostInner = true;
            break;
          }
        }
        if (!touchesHostInner) continue;

        // BFS component in G \ {fA, fB}
        std::vector<int> comp;
        std::queue<int> bfs;
        bfs.push(startF);
        seenInSub[startF] = 1;
        bool touchesHostOuter = false;
        double compArea = 0.0;

        while (!bfs.empty()) {
          const int u = bfs.front();
          bfs.pop();
          comp.push_back(u);
          compArea += res.faces[u].areaMm2;

          for (int eId : res.faceAdjEdges[u]) {
            const auto& ed = res.edges[eId];
            const int v = (ed.faceA == u) ? ed.faceB : ed.faceA;
            if (v == fA || v == fB) {
              if (isHostOuterEdge(ed.edge)) {
                touchesHostOuter = true;
              }
              continue;
            }
            if (!seenInSub[v]) {
              seenInSub[v] = 1;
              bfs.push(v);
            }
          }
        }

        if (!touchesHostOuter && compArea < 0.75 * hostPairArea) {
          for (int cf : comp) {
            res.faces[cf].skinSide = 0;
            res.faces[cf].oppositeFaceIdx = -1;
          }
        }
      }
    }
  }

  double pairedSkinArea = 0.0;
  for (const auto& f : res.faces) {
    if (f.skinSide == 1 || f.skinSide == 2) {
      pairedSkinArea += f.areaMm2;
    }
  }

  // Check if freeform non-developable surface area is significant (> 20% of skin area and not a small local bead)
  if (highGaussArea > 0.22 * std::max(pairedSkinArea, 1.0) && highGaussArea > 150.0) {
    res.classification = "freeform_non_developable";
    return res;
  }

  // Hardware / solid block / stepped CNC block filter:
  // Estimate expected trim edge area from bounding box + hole walls; paired uniform-thickness skins
  // must cover at least 58% of total solid surface area (and >= 70% of non-small-hole shell area).
  double smallHoleWallArea = 0.0;
  for (const auto& f : res.faces) {
    if (f.skinSide == 0 && (f.kind == SurfaceKind::Cylinder || f.kind == SurfaceKind::Cone)) {
      const double rad = (f.kind == SurfaceKind::Cylinder) ? f.cylinder.Radius() : f.cone.RefRadius();
      if (rad <= 25.0 && f.areaMm2 < 0.20 * pairedSkinArea) {
        smallHoleWallArea += f.areaMm2;
      }
    }
  }
  const double effectiveShellAndTrimArea = std::max(1.0, totalShapeArea - smallHoleWallArea);
  if (pairedSkinArea / effectiveShellAndTrimArea < 0.58) {
    res.classification = "solid_or_hardware";
    return res;
  }

  // Check for Closed Hollow Tube / Profile (`closed_tube_or_profile`):
  // 1) Pure 360-degree closed cylinder/cone with 0 longitudinal seam trim faces:
  bool hasPlanarSkin1 = false;
  int skin1FaceCount = 0;
  for (const auto& f : res.faces) {
    if (f.skinSide == 1) {
      ++skin1FaceCount;
      if (f.kind == SurfaceKind::Plane) hasPlanarSkin1 = true;
    }
  }

  if (skin1FaceCount == 1 && !hasPlanarSkin1) {
    for (const auto& f : res.faces) {
      if (f.skinSide != 1) continue;
      int linearSeamEdgesToTrim = 0;
      for (int eId : res.faceAdjEdges[f.faceIdx]) {
        const auto& ed = res.edges[eId];
        const int other = (ed.faceA == f.faceIdx) ? ed.faceB : ed.faceA;
        if (res.faces[other].skinSide == 0 && ed.isLinear && ed.lengthMm >= 1.2 * detectedT) {
          ++linearSeamEdgesToTrim;
        }
      }
      if (f.kind == SurfaceKind::Cylinder &&
          (f.cylinderAngleSpanRad >= 2.0 * M_PI - 0.02 || linearSeamEdgesToTrim == 0)) {
        res.classification = "closed_tube_or_profile";
        return res;
      }
      if (f.kind == SurfaceKind::Cone && linearSeamEdgesToTrim == 0) {
        res.classification = "closed_tube_or_profile";
        return res;
      }
    }
  }

  // 2) Polygonal/Rectangular Hollow Tube (RHS/SHS):
  //    - At least 3 planar skin1 faces
  //    - All skin1 face normals/cylinder axes are orthogonal to a common tube axis `tubeDir` (no base/cap plate!)
  //    - Every skin1 face forms a closed circumferential cycle with 0 longitudinal free edges!
  int planarSkin1Count = 0;
  std::vector<gp_Dir> skin1PlanarNormals;
  for (const auto& f : res.faces) {
    if (f.skinSide == 1 && f.kind == SurfaceKind::Plane) {
      ++planarSkin1Count;
      skin1PlanarNormals.push_back(f.sampleOutwardNormal);
    }
  }

  if (planarSkin1Count >= 3) {
    // Try finding a common tube axis orthogonal to all planar normals: cross two non-parallel normals
    gp_Dir candidateAxis(0, 0, 1);
    bool foundCandidateAxis = false;
    for (size_t i = 0; i < skin1PlanarNormals.size() && !foundCandidateAxis; ++i) {
      for (size_t j = i + 1; j < skin1PlanarNormals.size(); ++j) {
        gp_Vec cr = gp_Vec(skin1PlanarNormals[i]).Crossed(gp_Vec(skin1PlanarNormals[j]));
        if (cr.Magnitude() > 0.15) {
          candidateAxis = gp_Dir(cr);
          foundCandidateAxis = true;
          break;
        }
      }
    }

    if (foundCandidateAxis) {
      bool allNormalsOrthogonalToAxis = true;
      for (const auto& n : skin1PlanarNormals) {
        if (std::abs(n.Dot(candidateAxis)) > 0.05) {
          allNormalsOrthogonalToAxis = false;
          break;
        }
      }

      if (allNormalsOrthogonalToAxis) {
        // Check if any longitudinal edge (parallel to candidateAxis) of skinSide==1 touches a trim face (skinSide==0)!
        // In a closed tube (RHS/SHS), ALL longitudinal edges of skin1 connect to another skin1 face;
        // in an open C/U/hat profile, the 2 open lips have longitudinal edges touching trim faces!
        int longitudinalSkinToSkin = 0;
        int longitudinalSkinToTrim = 0;
        for (const auto& edge : res.edges) {
          if (!edge.isLinear || edge.lengthMm < 1.5 * detectedT) continue;
          if (std::abs(edge.tangentDir.Dot(candidateAxis)) < 0.96) continue;
          const int sA = res.faces[edge.faceA].skinSide;
          const int sB = res.faces[edge.faceB].skinSide;
          if (sA == 1 && sB == 1) {
            ++longitudinalSkinToSkin;
          } else if ((sA == 1 && sB == 0) || (sB == 1 && sA == 0)) {
            ++longitudinalSkinToTrim;
          }
        }
        if (longitudinalSkinToSkin >= 3 && longitudinalSkinToTrim == 0) {
          res.classification = "closed_tube_or_profile";
          return res;
        }
      }
    }
  }

  // Distinguish flat_sheet vs folded_sheet:
  // Check if all skinSide == 1 faces are coplanar planes!
  bool allCoplanar = true;
  const AagFaceNode* refPlaneFace = nullptr;
  for (const auto& f : res.faces) {
    if (f.skinSide != 1) continue;
    if (f.kind != SurfaceKind::Plane) {
      allCoplanar = false;
      break;
    }
    if (!refPlaneFace) {
      refPlaneFace = &f;
    } else {
      const double cosN = refPlaneFace->sampleOutwardNormal.Dot(f.sampleOutwardNormal);
      const double dPln = std::abs(
          gp_Vec(refPlaneFace->centroid, f.centroid).Dot(gp_Vec(refPlaneFace->sampleOutwardNormal)));
      if (cosN < 0.999 || dPln > 0.05) {
        allCoplanar = false;
        break;
      }
    }
  }

  res.classification = allCoplanar ? "flat_sheet" : "folded_sheet";
  return res;
}

} // namespace shsp
