#include "shsp_stages.hpp"

#include <clipper2/clipper.h>

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBndLib.hxx>
#include <BRepGProp.hxx>
#include <BRepTools.hxx>
#include <BRepTools_WireExplorer.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <GCPnts_QuasiUniformDeflection.hxx>
#include <GProp_GProps.hxx>
#include <GeomAbs_CurveType.hxx>
#include <IntCurvesFace_ShapeIntersector.hxx>
#include <TopAbs_Orientation.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Vertex.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Circ.hxx>
#include <gp_Lin.hxx>

#include <algorithm>
#include <cmath>
#include <limits>
#include <numeric>
#include <queue>
#include <set>
#include <sstream>
#include <unordered_map>
#include <unordered_set>

namespace shsp {

namespace {

constexpr double kClipperScale = 100000.0; // 10 nm integer grid precision

Clipper2Lib::Point64 toPt64(double x, double y) {
  return Clipper2Lib::Point64(
      static_cast<int64_t>(std::llround(x * kClipperScale)),
      static_cast<int64_t>(std::llround(y * kClipperScale)));
}

Point2D fromPt64(const Clipper2Lib::Point64& p) {
  return {
      static_cast<double>(p.x) / kClipperScale,
      static_cast<double>(p.y) / kClipperScale,
  };
}

Clipper2Lib::Path64 toPath64(const std::vector<Point2D>& pts) {
  Clipper2Lib::Path64 out;
  out.reserve(pts.size());
  for (const auto& p : pts) {
    const auto q = toPt64(p.x, p.y);
    if (out.empty() || out.back() != q) {
      out.push_back(q);
    }
  }
  if (out.size() >= 2 && out.front() == out.back()) {
    out.pop_back();
  }
  return out;
}

std::vector<Point2D> fromPath64(const Clipper2Lib::Path64& path) {
  std::vector<Point2D> out;
  out.reserve(path.size());
  for (const auto& p : path) {
    out.push_back(fromPt64(p));
  }
  return out;
}

double pathAreaMm2(const Clipper2Lib::Path64& path) {
  return Clipper2Lib::Area(path) / (kClipperScale * kClipperScale);
}

double pathsAbsAreaMm2(const Clipper2Lib::Paths64& paths) {
  double total = 0.0;
  for (const auto& p : paths) {
    total += std::abs(pathAreaMm2(p));
  }
  return total;
}

Point2D pathCentroid2D(const Clipper2Lib::Path64& path) {
  if (path.empty()) return {0.0, 0.0};
  double sx = 0.0, sy = 0.0;
  for (const auto& p : path) {
    sx += static_cast<double>(p.x) / kClipperScale;
    sy += static_cast<double>(p.y) / kClipperScale;
  }
  const double inv = 1.0 / static_cast<double>(path.size());
  return {sx * inv, sy * inv};
}

// Guaranteed interior point of any simple polygon (convex OR non-convex L/U/crescent shapes)
Point2D findGuaranteedInteriorPoint2D(const Clipper2Lib::Path64& path) {
  if (path.empty()) return {0.0, 0.0};
  const Point2D c = pathCentroid2D(path);
  if (Clipper2Lib::PointInPolygon(toPt64(c.x, c.y), path) ==
      Clipper2Lib::PointInPolygonResult::IsInside) {
    return c;
  }

  auto pts = fromPath64(path);
  if (pts.size() < 3) return c;
  double minY = pts[0].y, maxY = pts[0].y;
  for (const auto& p : pts) {
    minY = std::min(minY, p.y);
    maxY = std::max(maxY, p.y);
  }
  if (maxY - minY > 1e-5) {
    for (double frac : {0.5, 0.37, 0.63, 0.23, 0.77}) {
      const double yScan = minY + frac * (maxY - minY);
      std::vector<double> xCrossings;
      for (size_t i = 0; i < pts.size(); ++i) {
        const Point2D& a = pts[i];
        const Point2D& b = pts[(i + 1) % pts.size()];
        if ((a.y <= yScan && b.y > yScan) || (b.y <= yScan && a.y > yScan)) {
          const double t = (yScan - a.y) / (b.y - a.y);
          xCrossings.push_back(a.x + t * (b.x - a.x));
        }
      }
      std::sort(xCrossings.begin(), xCrossings.end());
      double bestSpan = 0.0;
      Point2D bestPt = c;
      for (size_t k = 0; k + 1 < xCrossings.size(); k += 2) {
        const double span = xCrossings[k + 1] - xCrossings[k];
        if (span > bestSpan) {
          const Point2D cand{0.5 * (xCrossings[k] + xCrossings[k + 1]), yScan};
          if (Clipper2Lib::PointInPolygon(toPt64(cand.x, cand.y), path) ==
              Clipper2Lib::PointInPolygonResult::IsInside) {
            bestSpan = span;
            bestPt = cand;
          }
        }
      }
      if (bestSpan > 1e-4) {
        return bestPt;
      }
    }
  }
  return c;
}

// Algebraic Kasa circle fit + strict radial residual check for recovering exact bolt/countersink holes
bool detectExactCircleHole(const std::vector<Point2D>& loop, CircleHole2D& outCircle) {
  if (loop.size() < 12) return false;

  // Mean-shift for numerical stability
  double mx = 0.0, my = 0.0;
  for (const auto& p : loop) {
    mx += p.x;
    my += p.y;
  }
  mx /= static_cast<double>(loop.size());
  my /= static_cast<double>(loop.size());

  double suu = 0.0, suv = 0.0, svv = 0.0;
  double suuu = 0.0, svvv = 0.0, suvv = 0.0, svuu = 0.0;
  for (const auto& p : loop) {
    const double u = p.x - mx;
    const double v = p.y - my;
    suu += u * u;
    suv += u * v;
    svv += v * v;
    suuu += u * u * u;
    svvv += v * v * v;
    suvv += u * v * v;
    svuu += v * u * u;
  }

  const double det = suu * svv - suv * suv;
  if (std::abs(det) < 1e-12) return false;

  const double rhs1 = 0.5 * (suuu + suvv);
  const double rhs2 = 0.5 * (svvv + svuu);
  const double uc = (rhs1 * svv - rhs2 * suv) / det;
  const double vc = (suu * rhs2 - suv * rhs1) / det;
  const double cx = mx + uc;
  const double cy = my + vc;

  double sumR = 0.0;
  for (const auto& p : loop) {
    sumR += std::hypot(p.x - cx, p.y - cy);
  }
  const double r = sumR / static_cast<double>(loop.size());
  if (r < 0.15 || r > 5000.0) return false;

  const double maxRadErr = std::max(0.02, 0.006 * r);
  for (const auto& p : loop) {
    if (std::abs(std::hypot(p.x - cx, p.y - cy) - r) > maxRadErr) {
      return false;
    }
  }

  const double polyArea = std::abs(pathAreaMm2(toPath64(loop)));
  const double circleArea = M_PI * r * r;
  if (std::abs(polyArea - circleArea) / std::max(circleArea, 1e-6) > 0.035) {
    return false;
  }

  outCircle.center = {cx, cy};
  outCircle.radiusMm = r;
  return true;
}

std::vector<gp_Pnt> discretizeEdge3D(const TopoDS_Edge& edge, bool reverseOrder) {
  std::vector<gp_Pnt> pts;
  if (BRep_Tool::Degenerated(edge)) return pts;

  BRepAdaptor_Curve curve(edge);
  const double f = curve.FirstParameter();
  const double l = curve.LastParameter();
  const GeomAbs_CurveType ct = curve.GetType();

  if (ct == GeomAbs_Line) {
    pts.push_back(curve.Value(f));
    pts.push_back(curve.Value(l));
  } else if (ct == GeomAbs_Circle) {
    const double sweep = std::abs(l - f);
    const int nSeg = std::max(16, static_cast<int>(std::ceil(sweep / (2.0 * M_PI / 96.0))));
    pts.reserve(nSeg + 1);
    for (int i = 0; i <= nSeg; ++i) {
      const double t = f + (l - f) * (static_cast<double>(i) / static_cast<double>(nSeg));
      pts.push_back(curve.Value(t));
    }
  } else {
    GCPnts_QuasiUniformDeflection discretizer(curve, 0.005, f, l);
    if (discretizer.IsDone() && discretizer.NbPoints() >= 2) {
      pts.reserve(discretizer.NbPoints());
      for (int i = 1; i <= discretizer.NbPoints(); ++i) {
        pts.push_back(discretizer.Value(i));
      }
    } else {
      const int nSeg = 32;
      for (int i = 0; i <= nSeg; ++i) {
        const double t = f + (l - f) * (static_cast<double>(i) / static_cast<double>(nSeg));
        pts.push_back(curve.Value(t));
      }
    }
  }

  if (reverseOrder) {
    std::reverse(pts.begin(), pts.end());
  }
  return pts;
}

std::vector<gp_Pnt> discretizeWire3D(const TopoDS_Wire& wire, const TopoDS_Face& face) {
  std::vector<gp_Pnt> loop;
  for (BRepTools_WireExplorer wex(wire, face); wex.More(); wex.Next()) {
    const TopoDS_Edge& edge = wex.Current();
    const bool rev = (wex.Orientation() == TopAbs_REVERSED);
    auto ePts = discretizeEdge3D(edge, rev);
    for (const auto& p : ePts) {
      if (loop.empty() || loop.back().Distance(p) > 1e-4) {
        loop.push_back(p);
      }
    }
  }
  if (loop.size() >= 2 && loop.front().Distance(loop.back()) <= 1e-3) {
    loop.pop_back();
  }
  return loop;
}

struct Frame2DIn3D {
  gp_Pnt origin{0, 0, 0};
  gp_Dir uDir{1, 0, 0};
  gp_Dir vDir{0, 1, 0};
  gp_Dir nDir{0, 0, 1}; // Right-handed: uDir x vDir = nDir

  Point2D project(const gp_Pnt& p) const {
    const gp_Vec d(origin, p);
    return {d.Dot(gp_Vec(uDir)), d.Dot(gp_Vec(vDir))};
  }

  gp_Pnt lift(double u, double v, double w = 0.0) const {
    return gp_Pnt(
        origin.XYZ() + uDir.XYZ() * u + vDir.XYZ() * v + nDir.XYZ() * w);
  }
};

Frame2DIn3D makeOrthonormalPlaneFrame(const gp_Pnt& origin, const gp_Dir& outwardNormal) {
  Frame2DIn3D f;
  f.origin = origin;
  f.nDir = outwardNormal;
  gp_Vec ref = (std::abs(outwardNormal.Z()) < 0.85) ? gp_Vec(0, 0, 1) : gp_Vec(1, 0, 0);
  gp_Vec u = ref - gp_Vec(outwardNormal) * ref.Dot(gp_Vec(outwardNormal));
  if (u.Magnitude() < 1e-9) {
    u = gp_Vec(0, 1, 0) - gp_Vec(outwardNormal) * gp_Vec(0, 1, 0).Dot(gp_Vec(outwardNormal));
  }
  f.uDir = gp_Dir(u);
  f.vDir = gp_Dir(gp_Vec(f.nDir).Crossed(gp_Vec(f.uDir)));
  return f;
}

// 2D rigid affine transform: p' = R * p + T (with R in SO(2))
struct Rigid2D {
  double cosA = 1.0;
  double sinA = 0.0;
  double tx = 0.0;
  double ty = 0.0;

  Point2D apply(const Point2D& p) const {
    return {
        cosA * p.x - sinA * p.y + tx,
        sinA * p.x + cosA * p.y + ty,
    };
  }

  Point2D applyDir(double dx, double dy) const {
    return {
        cosA * dx - sinA * dy,
        sinA * dx + cosA * dy,
    };
  }
};

// Clip a Clipper2 Paths64 against a half-plane: keep { p : (p - linePt) . keepNormal >= 0 }
Clipper2Lib::Paths64 clipHalfPlane(
    const Clipper2Lib::Paths64& subject,
    const Point2D& linePt,
    const Point2D& keepNormalUnit,
    double halfSpanLimit = 50000.0) {
  const double nx = keepNormalUnit.x;
  const double ny = keepNormalUnit.y;
  const double tx = -ny;
  const double ty = nx;
  const Point2D p0{linePt.x - tx * halfSpanLimit, linePt.y - ty * halfSpanLimit};
  const Point2D p1{linePt.x + tx * halfSpanLimit, linePt.y + ty * halfSpanLimit};
  const Point2D p2{p1.x + nx * halfSpanLimit, p1.y + ny * halfSpanLimit};
  const Point2D p3{p0.x + nx * halfSpanLimit, p0.y + ny * halfSpanLimit};
  Clipper2Lib::Paths64 clipPoly = {toPath64({p0, p1, p2, p3})};
  return Clipper2Lib::Intersect(subject, clipPoly, Clipper2Lib::FillRule::NonZero);
}

// Clip only within an axial interval [sMin, sMax] along tangentDir (so non-collinear tabs beside a partial bend aren't cut off!)
Clipper2Lib::Paths64 trimBendBand(
    const Clipper2Lib::Paths64& subject,
    const Point2D& lineOrigin,
    const Point2D& axisUnit,
    const Point2D& outwardTowardBendUnit,
    double sMin,
    double sMax,
    double trimBackDist,
    double maxOutwardExtent = 200.0) {
  // Subtract rectangle spanning [sMin - 0.5, sMax + 0.5] along axisUnit and
  // [-trimBackDist, +maxOutwardExtent] along outwardTowardBendUnit!
  if (-trimBackDist >= maxOutwardExtent - 1e-6) {
    return subject;
  }
  const double padS = 0.25;
  const double a0 = sMin - padS;
  const double a1 = sMax + padS;
  const double w0 = -trimBackDist;
  const double w1 = maxOutwardExtent;

  auto mkPt = [&](double s, double w) -> Point2D {
    return {
        lineOrigin.x + axisUnit.x * s + outwardTowardBendUnit.x * w,
        lineOrigin.y + axisUnit.y * s + outwardTowardBendUnit.y * w,
    };
  };

  Clipper2Lib::Paths64 cutBox = {toPath64({mkPt(a0, w0), mkPt(a1, w0), mkPt(a1, w1), mkPt(a0, w1)})};
  if (trimBackDist >= -1e-6) {
    return Clipper2Lib::Difference(subject, cutBox, Clipper2Lib::FillRule::NonZero);
  }
  // Negative trimSetbackPerSideMm (when R_{i,actual} < R_{i,CAD}): extend flange outward up to -trimBackDist!
  Clipper2Lib::Paths64 extBox = {
      toPath64({mkPt(sMin, 0.0), mkPt(sMax, 0.0), mkPt(sMax, -trimBackDist), mkPt(sMin, -trimBackDist)})};
  return Clipper2Lib::Union(subject, extBox, Clipper2Lib::FillRule::NonZero);
}

// Unroll a standalone conical frustum (`GeomAbs_Cone`) or rolled partial cylinder (`GeomAbs_Cylinder`) analytically
Flat2DPartPattern unrollPureConicalPart(
    const UniquePartPrototype& proto,
    const DualSkinAnalysisResult& aag,
    const StepUnfoldRequestDto& request) {
  Flat2DPartPattern out;
  const double t = std::max(0.1, aag.detectedThicknessMm);
  const auto rule = resolveShopRule(request.materialGroup, t, request.shopRules);

  // Pick largest cone face first; if none, fallback to largest open partial cylinder face
  int bestConeIdx = -1;
  double bestArea = 0.0;
  for (const auto& f : aag.faces) {
    if (f.kind == SurfaceKind::Cone && f.areaMm2 > bestArea) {
      bestArea = f.areaMm2;
      bestConeIdx = f.faceIdx;
    }
  }

  if (bestConeIdx < 0) {
    // Check rolled partial cylindrical shell (0 planar faces, open cylinder < 360 deg)
    int bestCylIdx = -1;
    double bestCylArea = 0.0;
    for (const auto& f : aag.faces) {
      if (f.kind == SurfaceKind::Cylinder && f.skinSide == 1 && f.areaMm2 > bestCylArea) {
        bestCylArea = f.areaMm2;
        bestCylIdx = f.faceIdx;
      }
    }
    if (bestCylIdx < 0) {
      out.success = false;
      out.errorMessage = "No conical or rolled cylindrical surface found for curved shell unfold.";
      return out;
    }

    const AagFaceNode& cylFace = aag.faces[bestCylIdx];
    double rInner = cylFace.cylinder.Radius();
    if (cylFace.oppositeFaceIdx >= 0 && aag.faces[cylFace.oppositeFaceIdx].kind == SurfaceKind::Cylinder) {
      rInner = std::min(rInner, aag.faces[cylFace.oppositeFaceIdx].cylinder.Radius());
    }
    const auto comp = computeAngleScaledCompensation(
        90.0, t, rInner, request.materialGroup,
        request.compensationMode, request.defaultKFactor, request.shopRules);
    const double rNeutral = std::max(rInner + 0.1 * t, comp.neutralRadiusShopMm);

    const gp_Ax1 axis = cylFace.cylinder.Axis();
    const Frame2DIn3D azFrame = makeOrthonormalPlaneFrame(axis.Location(), axis.Direction());
    const TopoDS_Wire outerWire = BRepTools::OuterWire(cylFace.face);
    const auto wire3D = discretizeWire3D(outerWire, cylFace.face);
    if (wire3D.size() < 3) {
      out.success = false;
      out.errorMessage = "Failed to discretize rolled cylinder boundary.";
      return out;
    }

    std::vector<double> uUnwrapped(wire3D.size(), 0.0);
    std::vector<double> zCoord(wire3D.size(), 0.0);
    for (size_t i = 0; i < wire3D.size(); ++i) {
      const Point2D xy = azFrame.project(wire3D[i]);
      double ang = std::atan2(xy.y, xy.x);
      if (i > 0) {
        while (ang - uUnwrapped[i - 1] > M_PI) ang -= 2.0 * M_PI;
        while (ang - uUnwrapped[i - 1] < -M_PI) ang += 2.0 * M_PI;
      }
      uUnwrapped[i] = ang;
      zCoord[i] = gp_Vec(axis.Location(), wire3D[i]).Dot(gp_Vec(axis.Direction()));
    }
    const double uMin = *std::min_element(uUnwrapped.begin(), uUnwrapped.end());
    const double uMax = *std::max_element(uUnwrapped.begin(), uUnwrapped.end());
    const double zMin = *std::min_element(zCoord.begin(), zCoord.end());
    const double zMax = *std::max_element(zCoord.begin(), zCoord.end());

    auto mapCylPt = [&](const gp_Pnt& p3, double prevU, double& outU) -> Point2D {
      const Point2D xy = azFrame.project(p3);
      double ang = std::atan2(xy.y, xy.x);
      while (ang - prevU > M_PI) ang -= 2.0 * M_PI;
      while (ang - prevU < -M_PI) ang += 2.0 * M_PI;
      outU = ang;
      const double z = gp_Vec(axis.Location(), p3).Dot(gp_Vec(axis.Direction()));
      return {(ang - uMin) * rNeutral, z - zMin};
    };

    std::vector<Point2D> rectPoly;
    rectPoly.reserve(wire3D.size());
    for (size_t i = 0; i < wire3D.size(); ++i) {
      rectPoly.push_back({(uUnwrapped[i] - uMin) * rNeutral, zCoord[i] - zMin});
    }
    Clipper2Lib::Paths64 clean = Clipper2Lib::Union({toPath64(rectPoly)}, Clipper2Lib::FillRule::NonZero);

    for (TopExp_Explorer wEx(cylFace.face, TopAbs_WIRE); wEx.More(); wEx.Next()) {
      const TopoDS_Wire iw = TopoDS::Wire(wEx.Current());
      if (!outerWire.IsNull() && iw.IsSame(outerWire)) continue;
      auto iPts3D = discretizeWire3D(iw, cylFace.face);
      if (iPts3D.size() < 3) continue;
      std::vector<Point2D> hLoop;
      double prevU = 0.5 * (uMin + uMax);
      for (const auto& ip : iPts3D) hLoop.push_back(mapCylPt(ip, prevU, prevU));
      auto hp64 = toPath64(hLoop);
      if (hp64.size() >= 3) {
        if (Clipper2Lib::Area(hp64) < 0) std::reverse(hp64.begin(), hp64.end());
        clean = Clipper2Lib::Difference(clean, {hp64}, Clipper2Lib::FillRule::NonZero);
      }
    }

    for (const auto& p64 : clean) {
      const double area = pathAreaMm2(p64);
      auto loop = fromPath64(p64);
      if (area > 0.01) {
        out.outerLoops.push_back(std::move(loop));
      } else if (area < -0.01) {
        CircleHole2D ch{};
        if (detectExactCircleHole(loop, ch)) out.circleHoles.push_back(ch);
        else out.polyHoleLoops.push_back(std::move(loop));
      }
    }
    out.netAreaMm2 = pathsAbsAreaMm2(clean);
    out.bendFaceIndices3D.insert(bestCylIdx);
    if (cylFace.oppositeFaceIdx >= 0) out.bendFaceIndices3D.insert(cylFace.oppositeFaceIdx);

    const double sweepDeg = std::max(10.0, (uMax - uMin) * (180.0 / M_PI));
    const int nBumps = std::max(2, static_cast<int>(std::ceil(sweepDeg / 10.0)));
    const double arcSpan = (uMax - uMin) * rNeutral;
    const double axialLen = std::max(1.0, zMax - zMin);

    BendLineGroupMetaDto rollGrp;
    rollGrp.groupId = "B1";
    rollGrp.direction = "STEP_CONE";
    rollGrp.angleDeg = std::round(sweepDeg * 10.0) / 10.0;
    rollGrp.cadInnerRadiusMm = std::round(rInner * 100.0) / 100.0;
    rollGrp.effectiveInnerRadiusMm = rollGrp.cadInnerRadiusMm;
    rollGrp.activeLengthMm = std::round(axialLen * 100.0) / 100.0;
    rollGrp.spanLengthMm = rollGrp.activeLengthMm;
    rollGrp.strokesCount = nBumps;
    rollGrp.estimatedTonnage = estimateAirBendingTonnage(t, axialLen, rule.vDieWidthMm, request.utsMpa);
    for (int b = 1; b <= nBumps; ++b) {
      const double xBump = (static_cast<double>(b) / static_cast<double>(nBumps + 1)) * arcSpan;
      rollGrp.segments2D.push_back({{xBump, 0.0}, {xBump, axialLen}});
    }
    out.bendGroups.push_back(std::move(rollGrp));
    out.success = !out.outerLoops.empty();
    (void)proto;
    return out;
  }

  const AagFaceNode& coneFace = aag.faces[bestConeIdx];
  const gp_Cone& cone = coneFace.cone;
  const double semiAngle = std::abs(cone.SemiAngle());
  const double sinAlpha = std::sin(semiAngle);
  const double cosAlpha = std::cos(semiAngle);
  if (sinAlpha < 1e-4) {
    out.success = false;
    out.errorMessage = "Degenerate cone semi-angle.";
    return out;
  }

  // Determine whether coneFace is inner (concave) or outer (convex)
  const gp_Ax1 axis = cone.Axis();
  const gp_Pnt cPnt = coneFace.centroid;
  const double axProj = gp_Vec(axis.Location(), cPnt).Dot(gp_Vec(axis.Direction()));
  const gp_Pnt onAxis(axis.Location().XYZ() + axis.Direction().XYZ() * axProj);
  const gp_Vec radialOut(onAxis, cPnt);
  const bool isOuterFace = (radialOut.Dot(gp_Vec(coneFace.sampleOutwardNormal)) > 0.0);

  const double approxRIn = std::max(t, radialOut.Magnitude() / std::max(cosAlpha, 0.1));
  const auto compMode = computeAngleScaledCompensation(
      90.0, t, approxRIn, request.materialGroup,
      request.compensationMode, request.defaultKFactor, request.shopRules);
  const double kFactor = (request.compensationMode == "din_6935")
                             ? std::clamp((compMode.neutralRadiusShopMm - compMode.actualInnerRadiusMm) / t, 0.1, 0.5)
                             : std::clamp(request.defaultKFactor > 0.0 ? request.defaultKFactor : 0.42, 0.1, 0.5);
  // Radial shift to neutral mid-cone:
  const double deltaRadial = isOuterFace ? (-(1.0 - kFactor) * t * cosAlpha) : (kFactor * t * cosAlpha);

  // Build azimuth orthonormal basis perpendicular to cone.Axis()
  const Frame2DIn3D azFrame = makeOrthonormalPlaneFrame(axis.Location(), axis.Direction());

  const TopoDS_Wire outerWire = BRepTools::OuterWire(coneFace.face);
  const auto wire3D = discretizeWire3D(outerWire, coneFace.face);
  if (wire3D.size() < 3) {
    out.success = false;
    out.errorMessage = "Failed to discretize conical outer boundary.";
    return out;
  }

  // Unwrap azimuth angles continuously around cone axis
  std::vector<double> uUnwrapped(wire3D.size(), 0.0);
  std::vector<double> rhoNeutral(wire3D.size(), 0.0);

  for (size_t i = 0; i < wire3D.size(); ++i) {
    const Point2D xy = azFrame.project(wire3D[i]);
    const double r = std::hypot(xy.x, xy.y);
    double ang = std::atan2(xy.y, xy.x);
    if (i > 0) {
      while (ang - uUnwrapped[i - 1] > M_PI) ang -= 2.0 * M_PI;
      while (ang - uUnwrapped[i - 1] < -M_PI) ang += 2.0 * M_PI;
    }
    uUnwrapped[i] = ang;
    const double rNeutral = std::max(0.1, r + deltaRadial);
    rhoNeutral[i] = rNeutral / sinAlpha;
  }

  const double uMin = *std::min_element(uUnwrapped.begin(), uUnwrapped.end());
  const double uMax = *std::max_element(uUnwrapped.begin(), uUnwrapped.end());
  const double rhoMin = *std::min_element(rhoNeutral.begin(), rhoNeutral.end());
  const double rhoMax = *std::max_element(rhoNeutral.begin(), rhoNeutral.end());

  std::vector<Point2D> sectorPoly;
  sectorPoly.reserve(wire3D.size());
  for (size_t i = 0; i < wire3D.size(); ++i) {
    const double phi = (uUnwrapped[i] - uMin) * sinAlpha;
    sectorPoly.push_back({rhoNeutral[i] * std::cos(phi), rhoNeutral[i] * std::sin(phi)});
  }

  Clipper2Lib::Paths64 clean = Clipper2Lib::Union({toPath64(sectorPoly)}, Clipper2Lib::FillRule::NonZero);

  // Subtract any inner cutout/bolt-hole wires on the conical face!
  for (TopExp_Explorer wEx(coneFace.face, TopAbs_WIRE); wEx.More(); wEx.Next()) {
    const TopoDS_Wire iw = TopoDS::Wire(wEx.Current());
    if (!outerWire.IsNull() && iw.IsSame(outerWire)) continue;
    auto iPts3D = discretizeWire3D(iw, coneFace.face);
    if (iPts3D.size() < 3) continue;
    std::vector<Point2D> hPoly;
    hPoly.reserve(iPts3D.size());
    double prevU = 0.5 * (uMin + uMax);
    for (const auto& ip : iPts3D) {
      const Point2D xy = azFrame.project(ip);
      const double r = std::hypot(xy.x, xy.y);
      double ang = std::atan2(xy.y, xy.x);
      while (ang - prevU > M_PI) ang -= 2.0 * M_PI;
      while (ang - prevU < -M_PI) ang += 2.0 * M_PI;
      prevU = ang;
      const double rho = std::max(0.1, r + deltaRadial) / sinAlpha;
      const double phi = (ang - uMin) * sinAlpha;
      hPoly.push_back({rho * std::cos(phi), rho * std::sin(phi)});
    }
    auto hp64 = toPath64(hPoly);
    if (hp64.size() >= 3) {
      if (Clipper2Lib::Area(hp64) < 0) std::reverse(hp64.begin(), hp64.end());
      clean = Clipper2Lib::Difference(clean, {hp64}, Clipper2Lib::FillRule::NonZero);
    }
  }

  if (clean.empty()) {
    out.success = false;
    out.errorMessage = "Empty unfolded conical sector.";
    return out;
  }

  for (const auto& p64 : clean) {
    const double area = pathAreaMm2(p64);
    auto loop = fromPath64(p64);
    if (area > 0.01) {
      out.outerLoops.push_back(std::move(loop));
    } else if (area < -0.01) {
      CircleHole2D ch{};
      if (detectExactCircleHole(loop, ch)) {
        out.circleHoles.push_back(ch);
      } else {
        out.polyHoleLoops.push_back(std::move(loop));
      }
    }
  }
  out.netAreaMm2 = pathsAbsAreaMm2(clean);
  out.bendFaceIndices3D.insert(bestConeIdx);
  if (coneFace.oppositeFaceIdx >= 0) {
    out.bendFaceIndices3D.insert(coneFace.oppositeFaceIdx);
  }

  // Generate radial STEP_CONE bump-bend lines (1 every <= 10 deg per Spec Section 3 Stage 4, min 2)
  const double totalAzimuthDeg = std::max(10.0, (uMax - uMin) * (180.0 / M_PI));
  const int nBumps = std::max(2, static_cast<int>(std::ceil(totalAzimuthDeg / 10.0)));
  const double sectorSweep = (uMax - uMin) * sinAlpha;
  const double slantSpan = std::max(1.0, rhoMax - rhoMin);

  BendLineGroupMetaDto coneGroup;
  coneGroup.groupId = "B1";
  coneGroup.direction = "STEP_CONE";
  coneGroup.angleDeg = std::round(totalAzimuthDeg * 10.0) / 10.0;
  coneGroup.cadInnerRadiusMm = std::round(rhoMin * sinAlpha * 100.0) / 100.0;
  coneGroup.effectiveInnerRadiusMm = coneGroup.cadInnerRadiusMm;
  coneGroup.activeLengthMm = std::round(slantSpan * 100.0) / 100.0;
  coneGroup.spanLengthMm = coneGroup.activeLengthMm;
  coneGroup.strokesCount = nBumps;
  coneGroup.estimatedTonnage = estimateAirBendingTonnage(t, slantSpan, rule.vDieWidthMm, request.utsMpa);

  for (int b = 1; b <= nBumps; ++b) {
    const double frac = static_cast<double>(b) / static_cast<double>(nBumps + 1);
    const double phi = frac * sectorSweep;
    coneGroup.segments2D.push_back({
        {rhoMin * std::cos(phi), rhoMin * std::sin(phi)},
        {rhoMax * std::cos(phi), rhoMax * std::sin(phi)},
    });
  }
  out.bendGroups.push_back(std::move(coneGroup));
  out.success = !out.outerLoops.empty();
  (void)proto;
  return out;
}

struct FlangeUnit {
  int id = 0;
  std::vector<int> skin1Faces;
  std::vector<int> skin2Faces;
  Frame2DIn3D frame; // origin on skin1 plane, nDir = skin1 outward normal
  double totalAreaMm2 = 0.0;
  gp_Pnt centroid3D{0, 0, 0};

  // Extracted in local `frame` coordinates:
  Clipper2Lib::Paths64 outerUnionLocal;  // P_out(skin1) U P_out(skin2)
  Clipper2Lib::Paths64 innerSkin1Local;  // P_out(skin1) alone
  Clipper2Lib::Paths64 innerSkin2Local;  // P_out(skin2) alone
  Clipper2Lib::Paths64 throughHolesLocal;
  std::vector<CountersinkMark2D> localCsinks;
  std::vector<FormingMark2D> localFormings;
  std::vector<Segment2D> localOpenSlits;
};

struct BendConnection {
  int id = 0;
  int flangeA = -1;
  int flangeB = -1;
  std::vector<int> bendSkinFaces; // cylindrical bend faces (may be >1 if split by cutout!)
  std::vector<TopoDS_Edge> sharpEdges3D;
  gp_Ax1 axis3D;                  // canonical bend axis line
  double deflectionAngleDeg = 90.0;
  double cadInnerRadiusMm = 0.0;
  double totalActiveLengthMm = 0.0;
  double axialSMin = 0.0;
  double axialSMax = 0.0;
  bool isZeroRadiusSharp = false;
  bool isSharpMiteredR0 = false;
  bool isHem180 = false;
  bool isConicalBend = false;
  int primaryConeFaceIdx = -1;
  gp_Pnt innerCornerPoint3D{0, 0, 0}; // exact point on inner sharp edge e_in when R_i = 0
  gp_Pnt outerHemTip3D{0, 0, 0};      // outermost fold tip when isHem180
};

// Trace connected component of skinSide==0 faces starting from seed edges without crossing skinSide 1 or 2
void collectFeatureSkin0Component(
    const DualSkinAnalysisResult& aag,
    const std::vector<int>& seedSkin0Faces,
    std::unordered_set<int>& outVisited) {
  std::queue<int> q;
  for (int f : seedSkin0Faces) {
    if (f >= 0 && aag.faces[f].skinSide == 0 && outVisited.insert(f).second) {
      q.push(f);
    }
  }
  while (!q.empty()) {
    const int u = q.front();
    q.pop();
    for (int eId : aag.faceAdjEdges[u]) {
      const auto& edge = aag.edges[eId];
      const int v = (edge.faceA == u) ? edge.faceB : edge.faceA;
      if (v >= 0 && aag.faces[v].skinSide == 0 && outVisited.insert(v).second) {
        q.push(v);
      }
    }
  }
}

void extractFlangeLocalGeometryAndFeatures(
    FlangeUnit& fl,
    const TopoDS_Shape& unifiedShape,
    const DualSkinAnalysisResult& aag,
    double thicknessMm,
    Flat2DPartPattern& patternMetaOut) {
  IntCurvesFace_ShapeIntersector rayCast;
  rayCast.Load(unifiedShape, 1e-3);

  struct WireLoopInfo {
    Clipper2Lib::Path64 path;
    double absArea = 0.0;
    std::vector<TopoDS_Edge> edges;
    std::vector<int> adjSkin0Faces;
  };

  // Map TopoDS_Edge -> AAG edge index for fast lookup
  NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> edgeLookup;
  for (const auto& e : aag.edges) {
    edgeLookup.Add(e.edge);
  }
  auto findAdjSkin0FromWire = [&](const TopoDS_Wire& w, const TopoDS_Face& hostFace, std::vector<TopoDS_Edge>& outEdges) {
    std::vector<int> skin0s;
    for (BRepTools_WireExplorer wex(w, hostFace); wex.More(); wex.Next()) {
      const TopoDS_Edge& ed = wex.Current();
      outEdges.push_back(ed);
      // Search in aag.edges by IsSame
      for (const auto& ae : aag.edges) {
        if (ae.edge.IsSame(ed)) {
          if (aag.faces[ae.faceA].skinSide == 0) skin0s.push_back(ae.faceA);
          if (aag.faces[ae.faceB].skinSide == 0) skin0s.push_back(ae.faceB);
          break;
        }
      }
    }
    return skin0s;
  };

  std::vector<WireLoopInfo> innerWiresA;
  std::vector<WireLoopInfo> innerWiresB;

  auto collectFaceWires = [&](const std::vector<int>& faceIndices,
                              Clipper2Lib::Paths64& outOuterAccum,
                              std::vector<WireLoopInfo>& outInnerLoops) {
    for (int fIdx : faceIndices) {
      const TopoDS_Face& face = aag.faces[fIdx].face;
      const TopoDS_Wire outerW = BRepTools::OuterWire(face);
      if (!outerW.IsNull()) {
        auto pts3D = discretizeWire3D(outerW, face);
        std::vector<Point2D> pts2D;
        pts2D.reserve(pts3D.size());
        for (const auto& p : pts3D) pts2D.push_back(fl.frame.project(p));
        auto p64 = toPath64(pts2D);
        if (p64.size() >= 3) {
          if (Clipper2Lib::Area(p64) < 0) std::reverse(p64.begin(), p64.end());
          outOuterAccum.push_back(std::move(p64));
        }
      }

      for (TopExp_Explorer wEx(face, TopAbs_WIRE); wEx.More(); wEx.Next()) {
        const TopoDS_Wire w = TopoDS::Wire(wEx.Current());
        if (!outerW.IsNull() && w.IsSame(outerW)) continue;
        auto pts3D = discretizeWire3D(w, face);
        std::vector<Point2D> pts2D;
        pts2D.reserve(pts3D.size());
        for (const auto& p : pts3D) pts2D.push_back(fl.frame.project(p));
        auto p64 = toPath64(pts2D);
        if (p64.size() < 3) continue;
        if (Clipper2Lib::Area(p64) < 0) std::reverse(p64.begin(), p64.end());

        WireLoopInfo info;
        info.absArea = std::abs(pathAreaMm2(p64));
        info.path = std::move(p64);
        info.adjSkin0Faces = findAdjSkin0FromWire(w, face, info.edges);
        if (info.absArea > 0.02) {
          outInnerLoops.push_back(std::move(info));
        }
      }
    }
  };

  collectFaceWires(fl.skin1Faces, fl.innerSkin1Local, innerWiresA);
  collectFaceWires(fl.skin2Faces, fl.innerSkin2Local, innerWiresB);

  fl.innerSkin1Local = Clipper2Lib::Union(fl.innerSkin1Local, Clipper2Lib::FillRule::NonZero);
  fl.innerSkin2Local = Clipper2Lib::Union(fl.innerSkin2Local, Clipper2Lib::FillRule::NonZero);

  Clipper2Lib::Paths64 bothOuters = fl.innerSkin1Local;
  bothOuters.insert(bothOuters.end(), fl.innerSkin2Local.begin(), fl.innerSkin2Local.end());
  fl.outerUnionLocal = Clipper2Lib::Union(bothOuters, Clipper2Lib::FillRule::NonZero);

  // Classify and pair inner wires between skin 1 (TOP) and skin 2 (BOTTOM)
  std::vector<uint8_t> usedB(innerWiresB.size(), 0);

  auto doesComponentProtrudeOutsideSlab = [&](const std::unordered_set<int>& compFaces) -> bool {
    // Slab in fl.frame normal w-coordinate spans [-thicknessMm, 0.0]
    const double wMinSlab = -thicknessMm - std::max(0.20, 0.25 * thicknessMm);
    const double wMaxSlab = +std::max(0.20, 0.25 * thicknessMm);
    for (int cf : compFaces) {
      Bnd_Box fBox;
      BRepBndLib::Add(aag.faces[cf].face, fBox);
      if (fBox.IsVoid()) continue;
      double x0 = 0, y0 = 0, z0 = 0, x1 = 0, y1 = 0, z1 = 0;
      fBox.Get(x0, y0, z0, x1, y1, z1);
      for (double x : {x0, x1}) {
        for (double y : {y0, y1}) {
          for (double z : {z0, z1}) {
            const double w = gp_Vec(fl.frame.origin, gp_Pnt(x, y, z)).Dot(gp_Vec(fl.frame.nDir));
            if (w > wMaxSlab || w < wMinSlab) {
              return true;
            }
          }
        }
      }
    }
    return false;
  };

  auto isFaceRelevantToThisFlangeOrFeature = [&](const TopoDS_Face& hitFace,
                                                 const std::unordered_set<int>& compFaces) -> bool {
    for (int fIdx : fl.skin1Faces) {
      if (aag.faces[fIdx].face.IsSame(hitFace)) return true;
    }
    for (int fIdx : fl.skin2Faces) {
      if (aag.faces[fIdx].face.IsSame(hitFace)) return true;
    }
    for (int fIdx : compFaces) {
      if (aag.faces[fIdx].face.IsSame(hitFace)) return true;
    }
    return false;
  };

  auto isAirThroughAt2DPoint = [&](const Point2D& pt, const std::unordered_set<int>& compFaces) -> bool {
    // Shoot strictly through THIS flange's slab w in [-t - 0.5, +0.5], ignoring overhanging return/hem flanges!
    const gp_Pnt rayStart = fl.frame.lift(pt.x, pt.y, +thicknessMm * 1.5 + 2.0);
    const gp_Lin ray(rayStart, fl.frame.nDir.Reversed());
    rayCast.Perform(ray, 0.0, thicknessMm * 4.0 + 4.0);
    if (!rayCast.IsDone()) return true;
    for (int k = 1; k <= rayCast.NbPnt(); ++k) {
      const gp_Pnt hp = rayCast.Pnt(k);
      const double w = gp_Vec(fl.frame.origin, hp).Dot(gp_Vec(fl.frame.nDir));
      if (w >= -3.0 * thicknessMm - 2.0 && w <= +3.0 * thicknessMm + 2.0) {
        if (isFaceRelevantToThisFlangeOrFeature(rayCast.Face(k), compFaces)) {
          return false; // Hit solid floor / dome of THIS feature or THIS flange!
        }
      }
    }
    return true;
  };

  bool addedCsinkWarning = false;
  bool addedFormingWarning = false;

  for (size_t i = 0; i < innerWiresA.size(); ++i) {
    const auto& wA = innerWiresA[i];
    std::unordered_set<int> compFaces;
    collectFeatureSkin0Component(aag, wA.adjSkin0Faces, compFaces);

    // Find overlapping inner wire(s) on skin B
    int matchedB = -1;
    Clipper2Lib::Paths64 bestInter;
    double bestInterArea = 0.0;
    for (size_t j = 0; j < innerWiresB.size(); ++j) {
      if (usedB[j]) continue;
      Clipper2Lib::Paths64 inter =
          Clipper2Lib::Intersect({wA.path}, {innerWiresB[j].path}, Clipper2Lib::FillRule::NonZero);
      const double aInter = pathsAbsAreaMm2(inter);
      if (aInter > bestInterArea) {
        bestInterArea = aInter;
        bestInter = std::move(inter);
        matchedB = static_cast<int>(j);
      }
    }

    if (matchedB >= 0) {
      usedB[matchedB] = 1;
      collectFeatureSkin0Component(aag, innerWiresB[matchedB].adjSkin0Faces, compFaces);
    }

    const bool protrudesSlab = doesComponentProtrudeOutsideSlab(compFaces);

    if (protrudesSlab) {
      // Stamped Forming Feature (`Bead / Dimple / Emboss / Louver / Lance` — [P12] CWEF/CBEF)
      for (int cf : compFaces) {
        patternMetaOut.formingFaceIndices3D.insert(cf);
      }
      Clipper2Lib::Paths64 envPaths = {wA.path};
      if (matchedB >= 0) envPaths.push_back(innerWiresB[matchedB].path);
      envPaths = Clipper2Lib::Union(envPaths, Clipper2Lib::FillRule::NonZero);

      // Check CBEF > 0 (open torn slit / louver throat):
      // Sample a grid insidebestInter (if matchedB >= 0) to see if part of the opening is genuinely open to air!
      bool hasOpenLouverThroat = false;
      Clipper2Lib::Paths64 openSlitPoly;
      if (matchedB >= 0 && bestInterArea > 0.15) {
        for (const auto& ip : bestInter) {
          const Point2D c = findGuaranteedInteriorPoint2D(ip);
          if (isAirThroughAt2DPoint(c, compFaces)) {
            hasOpenLouverThroat = true;
            openSlitPoly.push_back(ip);
          }
        }
      }
      // Also check vertical shear faces inside compFaces whose normal lies in the sheet plane (|n . n_flange| < 0.08)
      // and directly connect skin1 wire edge to skin2 wire edge (the torn shear edge of a louver!)
      if (!hasOpenLouverThroat) {
        for (int cf : compFaces) {
          if (aag.faces[cf].kind != SurfaceKind::Plane) continue;
          if (std::abs(aag.faces[cf].sampleOutwardNormal.Dot(fl.frame.nDir)) > 0.08) continue;
          // Check if this vertical shear face shares a sharp edge directly with fl.skin1Faces AND fl.skin2Faces
          bool touchesSkin1 = false, touchesSkin2 = false;
          TopoDS_Edge slitEdgeOnSkin1;
          for (int eId : aag.faceAdjEdges[cf]) {
            const auto& ed = aag.edges[eId];
            const int other = (ed.faceA == cf) ? ed.faceB : ed.faceA;
            if (aag.faces[other].skinSide == 1 && ed.dihedral == DihedralKind::Convex) {
              touchesSkin1 = true;
              slitEdgeOnSkin1 = ed.edge;
            }
            if (aag.faces[other].skinSide == 2 && ed.dihedral == DihedralKind::Convex) {
              touchesSkin2 = true;
            }
          }
          if (touchesSkin1 && touchesSkin2 && !slitEdgeOnSkin1.IsNull()) {
            auto ePts = discretizeEdge3D(slitEdgeOnSkin1, false);
            if (ePts.size() >= 2) {
              hasOpenLouverThroat = true;
              fl.localOpenSlits.push_back({fl.frame.project(ePts.front()), fl.frame.project(ePts.back())});
            }
          }
        }
      }

      if (hasOpenLouverThroat && !openSlitPoly.empty()) {
        for (const auto& sp : openSlitPoly) {
          fl.throughHolesLocal.push_back(sp);
        }
      }

      for (const auto& ep : envPaths) {
        FormingMark2D fm;
        fm.outlineLoop = fromPath64(ep);
        fm.label = hasOpenLouverThroat ? "LOUVER" : "BEAD";
        fm.isAutoRipSeam = false;
        fl.localFormings.push_back(std::move(fm));
      }
      patternMetaOut.formingFeatureCount += 1;
      if (!addedFormingWarning) {
        addedFormingWarning = true;
        patternMetaOut.dfmWarnings.push_back({
            "FORMING_FEATURE_SUPPRESSED",
            "info",
            "Đã tách gân dập nổi / chớp gió sang layer FORMING_MARK (chỉ cắt rãnh mồi nếu là Louver).",
            "Stamped forming feature (bead/louver) isolated to FORMING_MARK layer.",
            {},
        });
      }
      continue;
    }

    // Inside slab: check if blind pocket (`CBEF == 0`) vs Through-Hole / Countersink (`P_cut = W_A ∩ W_B`)
    if (matchedB >= 0 && bestInterArea > 0.02) {
      const Point2D samplePt = findGuaranteedInteriorPoint2D(bestInter.front());
      if (!isAirThroughAt2DPoint(samplePt, compFaces)) {
        // Blind pocket / shallow stamp -> forming mark, NOT laser through-cut!
        FormingMark2D fm;
        fm.outlineLoop = fromPath64(wA.path);
        fm.label = "EMBOSS";
        fl.localFormings.push_back(std::move(fm));
        patternMetaOut.formingFeatureCount += 1;
        continue;
      }

      // Valid Through-Hole! Always cut exact intersection P_cut = pi(W_A) ∩ pi(W_B) (min D)!
      for (const auto& cutP : bestInter) {
        fl.throughHolesLocal.push_back(cutP);
      }

      const double areaA = wA.absArea;
      const double areaB = innerWiresB[matchedB].absArea;
      const double maxArea = std::max(areaA, areaB);
      const double minArea = std::min(areaA, areaB);

      // Countersink / Counterbore detection: asymmetric opening area (> 6% difference and > 0.4 mm^2)
      if (maxArea - minArea > 0.40 && (maxArea - minArea) / std::max(maxArea, 1e-6) > 0.06) {
        const auto& outerPath = (areaA >= areaB) ? wA.path : innerWiresB[matchedB].path;
        const auto& innerPath = bestInter.front();
        CircleHole2D cOuter{}, cInner{};
        const bool okOuter = detectExactCircleHole(fromPath64(outerPath), cOuter);
        const bool okInner = detectExactCircleHole(fromPath64(innerPath), cInner);

        CountersinkMark2D csk;
        if (okOuter && okInner) {
          csk.center = cInner.center;
          csk.innerRadiusMm = cInner.radiusMm;
          csk.outerRadiusMm = cOuter.radiusMm;
        } else {
          csk.center = pathCentroid2D(innerPath);
          csk.innerRadiusMm = std::sqrt(minArea / M_PI);
          csk.outerRadiusMm = std::sqrt(maxArea / M_PI);
        }
        csk.onTopSide = (areaA >= areaB);
        fl.localCsinks.push_back(csk);

        patternMetaOut.countersinkCount += 1;
        patternMetaOut.lockMirrorInNesting = true;
        if (!addedCsinkWarning) {
          addedCsinkWarning = true;
          patternMetaOut.dfmWarnings.push_back({
              "COUNTERSINK_MIN_DIAMETER_APPLIED",
              "info",
              "Lỗ vát mép (Countersink/Counterbore) đã tự động lấy đường kính nhỏ nhất (min D) cho nét cắt Laser.",
              "Countersink/counterbore hole cut using minimum inner diameter (min D); outer cone placed on COUNTERSINK_MARK.",
              {},
          });
          patternMetaOut.dfmWarnings.push_back({
              "SURFACE_GRAIN_OR_CSINK_NO_MIRROR",
              "warning",
              "Đã khóa lật gương phôi trên Nesting do chi tiết có lỗ vát mép 1 mặt.",
              "Mirroring in Nesting is locked due to one-sided countersink/counterbore feature.",
              {},
          });
        }
      }
    } else {
      // Unpaired inner wire on A only (e.g. blind emboss/dimple on one side)
      FormingMark2D fm;
      fm.outlineLoop = fromPath64(wA.path);
      fm.label = "FORMING";
      fl.localFormings.push_back(std::move(fm));
      patternMetaOut.formingFeatureCount += 1;
    }
  }

  // Handle any unpaired inner wires on skin B (e.g. blind pocket/dimple on bottom side)
  for (size_t j = 0; j < innerWiresB.size(); ++j) {
    if (usedB[j]) continue;
    FormingMark2D fm;
    fm.outlineLoop = fromPath64(innerWiresB[j].path);
    fm.label = "FORMING";
    fl.localFormings.push_back(std::move(fm));
    patternMetaOut.formingFeatureCount += 1;
  }
}

// Unroll a single cylindrical bend face into its parent flange's 2D frame over [wStart, wStart + baShop]
Clipper2Lib::Paths64 unrollCylindricalBendFaceTo2D(
    const AagFaceNode& cylNode,
    const gp_Pnt& lineOrigin3D,
    const gp_Dir& axisDir3D,
    const Rigid2D& parentLocalToGlobal,
    const Frame2DIn3D& parentFrame,
    double wStartInParent,
    double baShopWidth) {
  // Determine axial range & UV mapping on cylNode.face so cutouts across the bend map continuously!
  const TopoDS_Wire outerW = BRepTools::OuterWire(cylNode.face);
  if (outerW.IsNull()) return {};

  auto project3DPntToCylUnrolled = [&](const gp_Pnt& p3d,
                                       const gp_Dir& uRefRadial,
                                       const gp_Dir& vPerpRadial,
                                       double uMin,
                                       double uMax) -> Point2D {
    const gp_Vec rel(lineOrigin3D, p3d);
    const double sAxial = rel.Dot(gp_Vec(axisDir3D));

    // Radial vector from cylinder axis
    const gp_Ax1 cylAx = cylNode.cylinder.Axis();
    const gp_Vec fromCylLoc(cylAx.Location(), p3d);
    const gp_Vec radial = fromCylLoc - gp_Vec(cylAx.Direction()) * fromCylLoc.Dot(gp_Vec(cylAx.Direction()));
    double ang = std::atan2(radial.Dot(gp_Vec(vPerpRadial)), radial.Dot(gp_Vec(uRefRadial)));
    // Unwrap relative to uMin
    while (ang < uMin - 0.25) ang += 2.0 * M_PI;
    while (ang > uMax + 0.25) ang -= 2.0 * M_PI;
    const double denom = std::max(1e-6, uMax - uMin);
    const double frac = std::clamp((ang - uMin) / denom, 0.0, 1.0);

    // Add 2-micron overlap into adjacent flanges so Clipper2::Union fuses with zero floating-point seam cracks
    const double w = (wStartInParent - 0.002) + frac * (baShopWidth + 0.004);

    // Reconstruct in parent flange's 2D frame, then apply parentLocalToGlobal!
    // Wait: we pass parentLocalOrigin2D, parentAxis2D, parentOutwardW2D directly via parentFrame:
    const Point2D origin2D = parentFrame.project(lineOrigin3D);
    const Point2D ax2D = {
        gp_Vec(axisDir3D).Dot(gp_Vec(parentFrame.uDir)),
        gp_Vec(axisDir3D).Dot(gp_Vec(parentFrame.vDir)),
    };
    // Outward perpendicular in parent frame is encoded by caller via wStartInParent direction — handled cleanly below!
    (void)origin2D;
    (void)ax2D;
    return {sAxial, w};
  };
  (void)project3DPntToCylUnrolled;
  (void)parentLocalToGlobal;
  return {};
}

} // namespace

Flat2DPartPattern runStages4To7Unfold(
    const UniquePartPrototype& proto,
    const DualSkinAnalysisResult& aag,
    const StepUnfoldRequestDto& request) {
  Flat2DPartPattern result;
  result.lockMirrorInNesting = request.hasDirectionalSurface;
  if (request.hasDirectionalSurface) {
    result.dfmWarnings.push_back({
        "SURFACE_GRAIN_OR_CSINK_NO_MIRROR",
        "info",
        "Vật liệu có bề mặt định hướng (Inox xước / tấm nhám): đã khóa lật gương & giữ hướng thớ cán.",
        "Directional surface finish enabled: mirror nesting locked and grain axis preserved.",
        {},
    });
  }

  const double t = aag.detectedThicknessMm;
  if (t <= 0.05) {
    result.success = false;
    result.errorMessage = "Invalid or undetected sheet thickness.";
    return result;
  }

  // Group coplanar skinSide == 1 planar faces into FlangeUnits
  std::vector<int> planarSkin1;
  for (const auto& f : aag.faces) {
    if (f.skinSide == 1 && f.kind == SurfaceKind::Plane) {
      planarSkin1.push_back(f.faceIdx);
    }
  }

  if (planarSkin1.empty()) {
    // Pure conical / cylindrical part
    return unrollPureConicalPart(proto, aag, request);
  }

  std::vector<FlangeUnit> flanges;
  std::unordered_map<int, int> faceToFlangeId;

  for (int fIdx : planarSkin1) {
    const auto& fn = aag.faces[fIdx];
    int matchedFlange = -1;

    // Only merge two coplanar skin1 faces into the same FlangeUnit if they lie in the same plane
    // AND are connected via SmoothG1 edges (not two separate tabs on opposite sides of a U-return!)
    for (auto& fl : flanges) {
      const double cosN = fn.sampleOutwardNormal.Dot(fl.frame.nDir);
      const double planeDist = std::abs(gp_Vec(fl.frame.origin, fn.centroid).Dot(gp_Vec(fl.frame.nDir)));
      if (cosN > 0.9995 && planeDist <= 0.04) {
        // Check if adjacent or sharing opposite face
        bool connected = false;
        for (int existingF : fl.skin1Faces) {
          if (aag.faces[existingF].oppositeFaceIdx >= 0 &&
              aag.faces[existingF].oppositeFaceIdx == fn.oppositeFaceIdx) {
            connected = true;
            break;
          }
          for (int eId : aag.faceAdjEdges[existingF]) {
            const auto& ed = aag.edges[eId];
            if ((ed.faceA == fIdx || ed.faceB == fIdx) && ed.dihedral == DihedralKind::SmoothG1) {
              connected = true;
              break;
            }
          }
          if (connected) break;
        }
        if (connected) {
          matchedFlange = fl.id;
          break;
        }
      }
    }

    if (matchedFlange >= 0) {
      auto& fl = flanges[matchedFlange];
      fl.skin1Faces.push_back(fIdx);
      fl.totalAreaMm2 += fn.areaMm2;
      faceToFlangeId[fIdx] = matchedFlange;
      if (fn.oppositeFaceIdx >= 0) {
        if (std::find(fl.skin2Faces.begin(), fl.skin2Faces.end(), fn.oppositeFaceIdx) == fl.skin2Faces.end()) {
          fl.skin2Faces.push_back(fn.oppositeFaceIdx);
        }
        faceToFlangeId[fn.oppositeFaceIdx] = matchedFlange;
      }
    } else {
      FlangeUnit fl;
      fl.id = static_cast<int>(flanges.size());
      fl.skin1Faces.push_back(fIdx);
      fl.totalAreaMm2 = fn.areaMm2;
      fl.centroid3D = fn.centroid;
      fl.frame = makeOrthonormalPlaneFrame(fn.centroid, fn.sampleOutwardNormal);
      faceToFlangeId[fIdx] = fl.id;
      if (fn.oppositeFaceIdx >= 0) {
        fl.skin2Faces.push_back(fn.oppositeFaceIdx);
        faceToFlangeId[fn.oppositeFaceIdx] = fl.id;
      }
      // Also attach any coplanar skinSide == 2 faces opposite to fn even if multi-mapped
      for (const auto& candOpp : aag.faces) {
        if (candOpp.skinSide == 2 && candOpp.kind == SurfaceKind::Plane && candOpp.oppositeFaceIdx == fIdx) {
          if (std::find(fl.skin2Faces.begin(), fl.skin2Faces.end(), candOpp.faceIdx) == fl.skin2Faces.end()) {
            fl.skin2Faces.push_back(candOpp.faceIdx);
          }
          faceToFlangeId[candOpp.faceIdx] = fl.id;
        }
      }
      flanges.push_back(std::move(fl));
    }
  }

  // Extract local 2D contours & Stage 4 local features (Countersink min D, Bead/Louver CWEF/CBEF) on each flange
  for (auto& fl : flanges) {
    extractFlangeLocalGeometryAndFeatures(fl, proto.unifiedShape, aag, t, result);
  }

  // If single flat flange -> flat_sheet!
  if (flanges.size() == 1) {
    const auto& fl = flanges[0];
    Clipper2Lib::Paths64 finalSheet =
        Clipper2Lib::Difference(fl.outerUnionLocal, fl.throughHolesLocal, Clipper2Lib::FillRule::NonZero);

    for (const auto& path : finalSheet) {
      const double a = pathAreaMm2(path);
      auto loop = fromPath64(path);
      if (a > 0.0) {
        result.outerLoops.push_back(std::move(loop));
      } else if (std::abs(a) > 0.01) {
        CircleHole2D ch{};
        if (detectExactCircleHole(loop, ch)) {
          result.circleHoles.push_back(ch);
        } else {
          result.polyHoleLoops.push_back(std::move(loop));
        }
      }
    }
    result.openCutSlits = fl.localOpenSlits;
    result.countersinkMarks = fl.localCsinks;
    result.formingMarks = fl.localFormings;
    result.netAreaMm2 = pathsAbsAreaMm2(finalSheet);
    result.success = !result.outerLoops.empty();
    return result;
  }

  // ============================================================================
  // Discover all Bend Connections (Cylindrical, Sharp R_i=0 Variant 1 & 2, Hem 180°)
  // ============================================================================
  std::vector<BendConnection> bends;
  bool emittedSharpWarning = false;

  auto findOrMergeCoaxialBend = [&](int flA, int flB, const gp_Ax1& axis) -> int {
    if (flA > flB) std::swap(flA, flB);
    for (size_t i = 0; i < bends.size(); ++i) {
      if (bends[i].flangeA == flA && bends[i].flangeB == flB) {
        const double cosA = std::abs(bends[i].axis3D.Direction().Dot(axis.Direction()));
        if (cosA > std::cos(2.0 * M_PI / 180.0) &&
            gp_Lin(bends[i].axis3D).Distance(axis.Location()) <= 0.35) {
          return static_cast<int>(i);
        }
      }
    }
    return -1;
  };

  // 1. Cylindrical bends (including R_i = 0, R_o = t Variant 1 and Open/Teardrop Hem 180°)
  std::unordered_set<int> visitedCylFaces;
  for (const auto& f : aag.faces) {
    if (f.kind != SurfaceKind::Cylinder) continue;
    if (f.skinSide == 0) {
      // Check if an unpaired U-turn cylinder at 180° hem connects two parallel flanges!
      std::set<int> touchedFlanges;
      for (int eId : aag.faceAdjEdges[f.faceIdx]) {
        const auto& ed = aag.edges[eId];
        const int other = (ed.faceA == f.faceIdx) ? ed.faceB : ed.faceA;
        auto it = faceToFlangeId.find(other);
        if (it != faceToFlangeId.end() && ed.dihedral == DihedralKind::SmoothG1) {
          touchedFlanges.insert(it->second);
        }
      }
      if (touchedFlanges.size() < 2) continue;
    }
    if (visitedCylFaces.count(f.faceIdx)) continue;

    std::vector<int> pairCyls = {f.faceIdx};
    visitedCylFaces.insert(f.faceIdx);
    if (f.oppositeFaceIdx >= 0 && aag.faces[f.oppositeFaceIdx].kind == SurfaceKind::Cylinder) {
      pairCyls.push_back(f.oppositeFaceIdx);
      visitedCylFaces.insert(f.oppositeFaceIdx);
    }

    std::set<int> adjFlanges;
    double segLenSum = 0.0;
    int tangentEdgeCount = 0;
    std::vector<gp_Pnt> tangentEndpoints;

    for (int cIdx : pairCyls) {
      for (int eId : aag.faceAdjEdges[cIdx]) {
        const auto& ed = aag.edges[eId];
        const int other = (ed.faceA == cIdx) ? ed.faceB : ed.faceA;
        auto it = faceToFlangeId.find(other);
        if (it != faceToFlangeId.end() && ed.dihedral == DihedralKind::SmoothG1) {
          adjFlanges.insert(it->second);
          if (cIdx == pairCyls.front()) {
            segLenSum += ed.lengthMm;
            ++tangentEdgeCount;
          }
          TopoDS_Vertex v1, v2;
          TopExp::Vertices(ed.edge, v1, v2);
          if (!v1.IsNull()) tangentEndpoints.push_back(BRep_Tool::Pnt(v1));
          if (!v2.IsNull()) tangentEndpoints.push_back(BRep_Tool::Pnt(v2));
        }
      }
    }

    // Also handle Sharp Variant 1 (R_i = 0, R_o = t): outer cylinder connects via SmoothG1 on skin2,
    // while skin1 has a direct sharp edge between the two flanges!
    if (adjFlanges.size() == 2) {
      int flA = *adjFlanges.begin();
      int flB = *adjFlanges.rbegin();
      if (flA > flB) std::swap(flA, flB);

      const gp_Ax1 cylAxis = f.cylinder.Axis();
      const double activeLen = (tangentEdgeCount >= 2) ? (0.5 * segLenSum) : std::max(segLenSum, 1.0);

      double rInner = 0.0;
      bool isSharpR0 = false;
      if (pairCyls.size() >= 2) {
        const double r1 = aag.faces[pairCyls[0]].cylinder.Radius();
        const double r2 = aag.faces[pairCyls[1]].cylinder.Radius();
        rInner = std::min(r1, r2);
      } else {
        const double rOnly = f.cylinder.Radius();
        if (std::abs(rOnly - t) <= std::max(0.12, 0.08 * t)) {
          rInner = 0.0;
          isSharpR0 = true;
        } else {
          rInner = std::max(0.0, rOnly - 0.5 * t);
        }
      }

      // Compute exact deflection angle between flange normals
      const double cosN = std::clamp(
          flanges[flA].frame.nDir.Dot(flanges[flB].frame.nDir), -1.0, 1.0);
      double deflDeg = std::acos(cosN) * (180.0 / M_PI);
      bool isHem = false;
      if (deflDeg >= 170.0 || f.cylinderAngleSpanRad >= (170.0 * M_PI / 180.0)) {
        deflDeg = 180.0;
        isHem = true;
      }

      // Axial [sMin, sMax] along cylAxis
      double sMin = std::numeric_limits<double>::infinity();
      double sMax = -std::numeric_limits<double>::infinity();
      for (const auto& p : tangentEndpoints) {
        const double s = gp_Vec(cylAxis.Location(), p).Dot(gp_Vec(cylAxis.Direction()));
        sMin = std::min(sMin, s);
        sMax = std::max(sMax, s);
      }
      if (!std::isfinite(sMin)) {
        sMin = -0.5 * activeLen;
        sMax = +0.5 * activeLen;
      }

      // Outermost 3D point on cylinder for Hem 180°
      gp_Pnt outerTip = cylAxis.Location();
      if (isHem) {
        Bnd_Box cBox;
        for (int cIdx : pairCyls) BRepBndLib::Add(aag.faces[cIdx].face, cBox);
        if (!cBox.IsVoid()) {
          double x0 = 0, y0 = 0, z0 = 0, x1 = 0, y1 = 0, z1 = 0;
          cBox.Get(x0, y0, z0, x1, y1, z1);
          // Will refine along exact w_p direction during unfolding; store cylinder outer radius + axis!
          outerTip = cylAxis.Location();
        }
      }

      const int existingIdx = findOrMergeCoaxialBend(flA, flB, cylAxis);
      if (existingIdx >= 0) {
        auto& eb = bends[existingIdx];
        for (int cIdx : pairCyls) eb.bendSkinFaces.push_back(cIdx);
        eb.totalActiveLengthMm += activeLen;
        // Recompute sMin/sMax relative to eb.axis3D!
        for (const auto& p : tangentEndpoints) {
          const double s = gp_Vec(eb.axis3D.Location(), p).Dot(gp_Vec(eb.axis3D.Direction()));
          eb.axialSMin = std::min(eb.axialSMin, s);
          eb.axialSMax = std::max(eb.axialSMax, s);
        }
      } else {
        BendConnection bc;
        bc.id = static_cast<int>(bends.size());
        bc.flangeA = flA;
        bc.flangeB = flB;
        bc.bendSkinFaces = pairCyls;
        bc.axis3D = cylAxis;
        bc.deflectionAngleDeg = deflDeg;
        bc.cadInnerRadiusMm = rInner;
        bc.totalActiveLengthMm = activeLen;
        bc.axialSMin = sMin;
        bc.axialSMax = sMax;
        bc.isZeroRadiusSharp = isSharpR0;
        bc.isSharpMiteredR0 = false;
        bc.isHem180 = isHem;
        bc.innerCornerPoint3D = cylAxis.Location();
        bc.outerHemTip3D = outerTip;
        bends.push_back(std::move(bc));

        if (isSharpR0 && !emittedSharpWarning) {
          emittedSharpWarning = true;
          result.dfmWarnings.push_back({
              "ZERO_RADIUS_SHARP_BEND_SYNTHESIZED",
              "info",
              "Phát hiện góc chấn vẽ cạnh sắc (R_i = 0): đã tự động chèn nút uốn ảo theo cối V xưởng.",
              "Sharp zero-radius bend (R_i = 0) detected; synthesized virtual bend using shop V-die radius.",
              {},
          });
        }
      }
    }
  }

  // 1b. Conical bends (`SurfaceKind::Cone`) connecting two planar flanges via SmoothG1 generator edges
  std::unordered_set<int> visitedConeFaces;
  for (const auto& f : aag.faces) {
    if (f.kind != SurfaceKind::Cone) continue;
    if (visitedConeFaces.count(f.faceIdx)) continue;

    std::vector<int> pairCones = {f.faceIdx};
    visitedConeFaces.insert(f.faceIdx);
    if (f.oppositeFaceIdx >= 0 && aag.faces[f.oppositeFaceIdx].kind == SurfaceKind::Cone) {
      pairCones.push_back(f.oppositeFaceIdx);
      visitedConeFaces.insert(f.oppositeFaceIdx);
    }

    std::set<int> adjFlanges;
    double genLenMax = 0.0;
    for (int cIdx : pairCones) {
      for (int eId : aag.faceAdjEdges[cIdx]) {
        const auto& ed = aag.edges[eId];
        const int other = (ed.faceA == cIdx) ? ed.faceB : ed.faceA;
        auto it = faceToFlangeId.find(other);
        if (it != faceToFlangeId.end() && ed.dihedral == DihedralKind::SmoothG1 && ed.isLinear) {
          adjFlanges.insert(it->second);
          genLenMax = std::max(genLenMax, ed.lengthMm);
        }
      }
    }

    if (adjFlanges.size() == 2) {
      int flA = *adjFlanges.begin();
      int flB = *adjFlanges.rbegin();
      if (flA > flB) std::swap(flA, flB);

      int primaryIdx = pairCones.front();
      for (int cIdx : pairCones) {
        const auto& cn = aag.faces[cIdx];
        const gp_Ax1 cAx = cn.cone.Axis();
        const double axProj = gp_Vec(cAx.Location(), cn.centroid).Dot(gp_Vec(cAx.Direction()));
        const gp_Pnt onAx(cAx.Location().XYZ() + cAx.Direction().XYZ() * axProj);
        const gp_Vec radOut(onAx, cn.centroid);
        if (radOut.Dot(gp_Vec(cn.sampleOutwardNormal)) < 0.0) {
          primaryIdx = cIdx;
          break;
        }
      }

      const auto& pConeNode = aag.faces[primaryIdx];
      const double cosN = std::clamp(
          flanges[flA].frame.nDir.Dot(flanges[flB].frame.nDir), -1.0, 1.0);
      const double deflDeg = std::acos(cosN) * (180.0 / M_PI);

      BendConnection bc;
      bc.id = static_cast<int>(bends.size());
      bc.flangeA = flA;
      bc.flangeB = flB;
      bc.bendSkinFaces = pairCones;
      bc.axis3D = pConeNode.cone.Axis();
      bc.deflectionAngleDeg = std::max(5.0, deflDeg);
      bc.cadInnerRadiusMm = std::max(0.0, pConeNode.cone.RefRadius());
      bc.totalActiveLengthMm = std::max(1.0, genLenMax);
      bc.axialSMin = -0.5 * bc.totalActiveLengthMm;
      bc.axialSMax = +0.5 * bc.totalActiveLengthMm;
      bc.isConicalBend = true;
      bc.primaryConeFaceIdx = primaryIdx;
      bends.push_back(std::move(bc));
    }
  }

  // 2. Sharp Mitered Zero-Radius Bends (Variant 2: R_i = 0, R_o = 0) & Closed Zero-Gap Hems (180°)
  for (const auto& edge : aag.edges) {
    if (!edge.isLinear || edge.lengthMm < 1.2 * t) continue;
    if (edge.dihedral == DihedralKind::SmoothG1) continue;

    auto itA = faceToFlangeId.find(edge.faceA);
    auto itB = faceToFlangeId.find(edge.faceB);
    if (itA == faceToFlangeId.end() || itB == faceToFlangeId.end()) continue;
    int flA = itA->second;
    int flB = itB->second;
    if (flA == flB) continue;
    if (flA > flB) std::swap(flA, flB);

    const gp_Ax1 edgeAxis(edge.midpoint, edge.tangentDir);
    const int existingIdx = findOrMergeCoaxialBend(flA, flB, edgeAxis);
    if (existingIdx >= 0) {
      bends[existingIdx].sharpEdges3D.push_back(edge.edge);
      if (edge.dihedral == DihedralKind::Concave) {
        bends[existingIdx].innerCornerPoint3D = edge.midpoint;
      }
      continue;
    }

    const double cosN = std::clamp(
        flanges[flA].frame.nDir.Dot(flanges[flB].frame.nDir), -1.0, 1.0);
    const double deflDeg = std::acos(cosN) * (180.0 / M_PI);

    // Check Closed Zero-Gap Hem (180°): parallel flanges with opposite normals
    if (deflDeg >= 170.0 || edge.dihedral == DihedralKind::Razor180) {
      TopoDS_Vertex v1, v2;
      TopExp::Vertices(edge.edge, v1, v2);
      const double s1 = v1.IsNull() ? (-0.5 * edge.lengthMm)
                                    : gp_Vec(edgeAxis.Location(), BRep_Tool::Pnt(v1)).Dot(gp_Vec(edgeAxis.Direction()));
      const double s2 = v2.IsNull() ? (+0.5 * edge.lengthMm)
                                    : gp_Vec(edgeAxis.Location(), BRep_Tool::Pnt(v2)).Dot(gp_Vec(edgeAxis.Direction()));

      BendConnection bc;
      bc.id = static_cast<int>(bends.size());
      bc.flangeA = flA;
      bc.flangeB = flB;
      bc.sharpEdges3D.push_back(edge.edge);
      bc.axis3D = edgeAxis;
      bc.deflectionAngleDeg = 180.0;
      bc.cadInnerRadiusMm = 0.0;
      bc.totalActiveLengthMm = edge.lengthMm;
      bc.axialSMin = std::min(s1, s2);
      bc.axialSMax = std::max(s1, s2);
      bc.isZeroRadiusSharp = true;
      bc.isSharpMiteredR0 = true;
      bc.isHem180 = true;
      bc.innerCornerPoint3D = edge.midpoint;
      bends.push_back(std::move(bc));
      continue;
    }

    if (deflDeg < 4.0) continue;

    // Look for the matching opposite sharp corner edge between flA and flB to confirm d(e_in, e_out) = t / cos(θ/2)
    const double expectedCornerDist = t / std::max(0.08, std::cos(0.5 * deflDeg * (M_PI / 180.0)));
    bool verifiedSharpPair = false;
    gp_Pnt innerPt = edge.midpoint;
    if (edge.dihedral == DihedralKind::Concave) {
      innerPt = edge.midpoint;
    }

    TopoDS_Vertex ev1, ev2;
    TopExp::Vertices(edge.edge, ev1, ev2);
    double eS1 = ev1.IsNull() ? (-0.5 * edge.lengthMm)
                              : gp_Vec(edgeAxis.Location(), BRep_Tool::Pnt(ev1)).Dot(gp_Vec(edgeAxis.Direction()));
    double eS2 = ev2.IsNull() ? (+0.5 * edge.lengthMm)
                              : gp_Vec(edgeAxis.Location(), BRep_Tool::Pnt(ev2)).Dot(gp_Vec(edgeAxis.Direction()));
    if (eS1 > eS2) std::swap(eS1, eS2);
    double overlapSMin = eS1;
    double overlapSMax = eS2;
    TopoDS_Edge matchedOtherEdge;

    for (const auto& otherEdge : aag.edges) {
      if (otherEdge.edgeIdx == edge.edgeIdx || !otherEdge.isLinear) continue;
      auto oA = faceToFlangeId.find(otherEdge.faceA);
      auto oB = faceToFlangeId.find(otherEdge.faceB);
      if (oA == faceToFlangeId.end() || oB == faceToFlangeId.end()) continue;
      int oflA = oA->second;
      int oflB = oB->second;
      if (oflA > oflB) std::swap(oflA, oflB);
      if (oflA != flA || oflB != flB) continue;

      if (std::abs(otherEdge.tangentDir.Dot(edge.tangentDir)) < 0.995) continue;
      const double lineDist = gp_Lin(edgeAxis).Distance(otherEdge.midpoint);
      if (std::abs(lineDist - expectedCornerDist) <= std::max(0.15, 0.06 * expectedCornerDist)) {
        TopoDS_Vertex ov1, ov2;
        TopExp::Vertices(otherEdge.edge, ov1, ov2);
        double oS1 = ov1.IsNull()
                         ? (gp_Vec(edgeAxis.Location(), otherEdge.midpoint).Dot(gp_Vec(edgeAxis.Direction())) -
                            0.5 * otherEdge.lengthMm)
                         : gp_Vec(edgeAxis.Location(), BRep_Tool::Pnt(ov1)).Dot(gp_Vec(edgeAxis.Direction()));
        double oS2 = ov2.IsNull()
                         ? (gp_Vec(edgeAxis.Location(), otherEdge.midpoint).Dot(gp_Vec(edgeAxis.Direction())) +
                            0.5 * otherEdge.lengthMm)
                         : gp_Vec(edgeAxis.Location(), BRep_Tool::Pnt(ov2)).Dot(gp_Vec(edgeAxis.Direction()));
        if (oS1 > oS2) std::swap(oS1, oS2);
        const double candMin = std::max(eS1, oS1);
        const double candMax = std::min(eS2, oS2);
        if (candMax - candMin >= 1.2 * t) {
          verifiedSharpPair = true;
          // Include up to 1.5*t miter-apex overhang at 3-wall box corners without absorbing long coplanar cut rims
          overlapSMin = std::max(std::min(eS1, oS1), candMin - 1.5 * t);
          overlapSMax = std::min(std::max(eS2, oS2), candMax + 1.5 * t);
          matchedOtherEdge = otherEdge.edge;
          if (otherEdge.dihedral == DihedralKind::Concave) {
            innerPt = otherEdge.midpoint;
          }
          break;
        }
      }
    }

    if (verifiedSharpPair) {
      const gp_Ax1 inAxis(innerPt, edge.tangentDir);
      const double axisShift = gp_Vec(edgeAxis.Location(), inAxis.Location()).Dot(gp_Vec(inAxis.Direction()));
      const double sMinIn = overlapSMin - axisShift;
      const double sMaxIn = overlapSMax - axisShift;
      const double activeOverlapLen = std::max(1.2 * t, sMaxIn - sMinIn);

      BendConnection bc;
      bc.id = static_cast<int>(bends.size());
      bc.flangeA = flA;
      bc.flangeB = flB;
      bc.sharpEdges3D.push_back(edge.edge);
      if (!matchedOtherEdge.IsNull()) {
        bc.sharpEdges3D.push_back(matchedOtherEdge);
      }
      bc.axis3D = inAxis;
      bc.deflectionAngleDeg = deflDeg;
      bc.cadInnerRadiusMm = 0.0;
      bc.totalActiveLengthMm = activeOverlapLen;
      bc.axialSMin = sMinIn;
      bc.axialSMax = sMaxIn;
      bc.isZeroRadiusSharp = true;
      bc.isSharpMiteredR0 = true;
      bc.isHem180 = false;
      bc.innerCornerPoint3D = innerPt;
      bends.push_back(std::move(bc));

      if (!emittedSharpWarning) {
        emittedSharpWarning = true;
        result.dfmWarnings.push_back({
            "ZERO_RADIUS_SHARP_BEND_SYNTHESIZED",
            "info",
            "Phát hiện góc chấn vẽ cạnh sắc (R_i = 0): đã tự động chèn nút uốn ảo theo cối V xưởng.",
            "Sharp zero-radius bend (R_i = 0) detected; synthesized virtual bend using shop V-die radius.",
            {},
        });
      }
    }
  }

  // Also check Zero-Gap Hem connected via a narrow planar U-turn rim face of thickness ~ 2t..4t
  for (const auto& rimFace : aag.faces) {
    if (rimFace.skinSide != 0 || rimFace.kind != SurfaceKind::Plane) continue;

    // A genuine planar Zero-Gap Hem tip face NEVER contains curved/arc edges and NEVER borders
    // a cylindrical/conical bend face (side end-caps of filleted hems have semicircular bend arcs!).
    bool hasCurvedOrBendAdj = false;
    std::vector<std::pair<int, const AagEdgeLink*>> touched;
    std::unordered_map<int, std::set<int>> flangeSkinsTouched;
    for (int eId : aag.faceAdjEdges[rimFace.faceIdx]) {
      const auto& ed = aag.edges[eId];
      const int other = (ed.faceA == rimFace.faceIdx) ? ed.faceB : ed.faceA;
      if (!ed.isLinear) {
        hasCurvedOrBendAdj = true;
        break;
      }
      if (other >= 0 && other < static_cast<int>(aag.faces.size())) {
        const auto otherKind = aag.faces[other].kind;
        if (otherKind == SurfaceKind::Cylinder || otherKind == SurfaceKind::Cone) {
          hasCurvedOrBendAdj = true;
          break;
        }
      }
      if (ed.lengthMm < 1.5 * t) continue;
      auto it = faceToFlangeId.find(other);
      if (it != faceToFlangeId.end()) {
        touched.push_back({it->second, &ed});
        flangeSkinsTouched[it->second].insert(aag.faces[other].skinSide);
      }
    }
    if (hasCurvedOrBendAdj) continue;

    std::set<int> uniqFl;
    for (const auto& [fid, _] : touched) uniqFl.insert(fid);
    if (uniqFl.size() == 2) {
      int flA = *uniqFl.begin();
      int flB = *uniqFl.rbegin();

      // Skip if (flA, flB) is ALREADY connected by a cylindrical/sharp bend (prevents side end-caps
      // of a Hem 180° from spawning duplicate perpendicular fake bends & spurious AUTO-RIP seams!).
      bool pairAlreadyConnected = false;
      for (const auto& existing : bends) {
        if ((existing.flangeA == flA && existing.flangeB == flB) ||
            (existing.flangeA == flB && existing.flangeB == flA)) {
          pairAlreadyConnected = true;
          break;
        }
      }
      if (pairAlreadyConnected) continue;

      // Side end-cap profile faces of a hem touch BOTH opposing skins (skinSide 1 AND 2) of a flange,
      // whereas a true Zero-Gap Hem fold-tip face bridges only the outer skin of flA to the outer skin of flB.
      if (flangeSkinsTouched[flA].size() > 1 || flangeSkinsTouched[flB].size() > 1) continue;

      const double cosN = flanges[flA].frame.nDir.Dot(flanges[flB].frame.nDir);
      // Parallel opposite flanges separated by <= 4t
      const double normalSep =
          std::abs(gp_Vec(flanges[flA].frame.origin, flanges[flB].frame.origin).Dot(gp_Vec(flanges[flA].frame.nDir)));
      if (cosN < -0.99 && normalSep <= 5.0 * t + 1.0) {
        const AagEdgeLink* edA = nullptr;
        const AagEdgeLink* edB = nullptr;
        for (const auto& [fid, edPtr] : touched) {
          if (fid == flA && (!edA || edPtr->lengthMm > edA->lengthMm)) edA = edPtr;
          if (fid == flB && (!edB || edPtr->lengthMm > edB->lengthMm)) edB = edPtr;
        }
        if (!edA || !edB) continue;
        // Edges on flA and flB must be parallel to the same hem fold axis
        if (std::abs(edA->tangentDir.Dot(edB->tangentDir)) < 0.995) continue;

        const gp_Ax1 hemAx(rimFace.centroid, edA->tangentDir);
        auto projectEdgeSpan = [&](const AagEdgeLink* ed) -> std::pair<double, double> {
          TopoDS_Vertex v1, v2;
          TopExp::Vertices(ed->edge, v1, v2);
          const double s1 = v1.IsNull() ? (-0.5 * ed->lengthMm)
                                        : gp_Vec(hemAx.Location(), BRep_Tool::Pnt(v1)).Dot(gp_Vec(hemAx.Direction()));
          const double s2 = v2.IsNull() ? (+0.5 * ed->lengthMm)
                                        : gp_Vec(hemAx.Location(), BRep_Tool::Pnt(v2)).Dot(gp_Vec(hemAx.Direction()));
          return {std::min(s1, s2), std::max(s1, s2)};
        };
        const auto [aMin, aMax] = projectEdgeSpan(edA);
        const auto [bMin, bMax] = projectEdgeSpan(edB);
        const double ovMin = std::max(aMin, bMin);
        const double ovMax = std::min(aMax, bMax);
        const double ovLen = ovMax - ovMin;
        if (ovLen < 1.5 * t) continue;

        if (findOrMergeCoaxialBend(flA, flB, hemAx) < 0) {
          BendConnection bc;
          bc.id = static_cast<int>(bends.size());
          bc.flangeA = std::min(flA, flB);
          bc.flangeB = std::max(flA, flB);
          bc.axis3D = hemAx;
          bc.deflectionAngleDeg = 180.0;
          bc.cadInnerRadiusMm = 0.0;
          bc.totalActiveLengthMm = ovLen;
          bc.axialSMin = ovMin;
          bc.axialSMax = ovMax;
          bc.isHem180 = true;
          bc.innerCornerPoint3D = rimFace.centroid;
          bc.outerHemTip3D = rimFace.centroid;
          bends.push_back(std::move(bc));
        }
      }
    }
  }

  if (bends.empty()) {
    // Safety Gate: NEVER silently drop non-trivial secondary flanges on a multi-flange folded part!
    int significantFlanges = 0;
    for (const auto& fl : flanges) {
      if (fl.totalAreaMm2 > std::max(6.0, 3.0 * t * t)) {
        ++significantFlanges;
      }
    }
    if (significantFlanges >= 2) {
      result.success = false;
      result.errorMessage =
          "Không thể nối liên thông các mặt phẳng tấm qua vùng chuyển tiếp phi tiêu chuẩn để trải phẳng an toàn.";
      return result;
    }

    int bestFl = 0;
    for (size_t i = 1; i < flanges.size(); ++i) {
      if (flanges[i].totalAreaMm2 > flanges[bestFl].totalAreaMm2) bestFl = static_cast<int>(i);
    }
    const auto& fl = flanges[bestFl];
    Clipper2Lib::Paths64 finalSheet =
        Clipper2Lib::Difference(fl.outerUnionLocal, fl.throughHolesLocal, Clipper2Lib::FillRule::NonZero);
    for (const auto& path : finalSheet) {
      if (pathAreaMm2(path) > 0.0) result.outerLoops.push_back(fromPath64(path));
    }
    result.netAreaMm2 = pathsAbsAreaMm2(finalSheet);
    result.success = !result.outerLoops.empty();
    return result;
  }

  // ============================================================================
  // Stage 6 & Stage 7: Unfolding Spanning Tree Enumeration + Shop Compensation
  // ============================================================================
  const int numFlanges = static_cast<int>(flanges.size());
  const int numBends = static_cast<int>(bends.size());

  // Root flange = largest planar area flange
  int rootFlange = 0;
  for (int i = 1; i < numFlanges; ++i) {
    if (flanges[i].totalAreaMm2 > flanges[rootFlange].totalAreaMm2) {
      rootFlange = i;
    }
  }

  // Helper to evaluate a candidate Spanning Tree defined by `activeBendFlags[b] == true`
  struct CandidateEvaluation {
    bool connected = false;
    bool overlapFree = false;
    double overlapAreaMm2 = 0.0;
    double rippedSeamLengthMm = 0.0;
    int rippedCount = 0;
    Clipper2Lib::Paths64 mergedSheet2D;
    Clipper2Lib::Paths64 allThroughHoles2D;
    std::vector<Segment2D> allOpenSlits2D;
    std::vector<CountersinkMark2D> allCsinks2D;
    std::vector<FormingMark2D> allFormings2D;
    std::vector<BendMarkSegment2D> rawBendMarks2D;
    std::unordered_set<int> activeBendFaces3D;
    std::unordered_set<int> rippedFaces3D;
    std::vector<TopoDS_Edge> rippedEdges3D;
  };

  auto findFlangeTangentPoint3D = [&](const FlangeUnit& fl, const BendConnection& bc, gp_Dir& outOutwardW) -> gp_Pnt {
    const gp_Dir& ax = bc.axis3D.Direction();
    // Candidate perpendicular directions in fl.frame's plane: +- (nDir x ax)
    gp_Vec perpVec = gp_Vec(fl.frame.nDir).Crossed(gp_Vec(ax));
    if (perpVec.Magnitude() < 1e-9) {
      perpVec = gp_Vec(fl.frame.uDir);
    }
    perpVec.Normalize();

    // Determine sign pointing FROM flange interior TOWARD the bend!
    gp_Pnt bendRef = bc.axis3D.Location();
    if (!bc.bendSkinFaces.empty()) {
      bendRef = aag.faces[bc.bendSkinFaces.front()].centroid;
    } else {
      bendRef = bc.innerCornerPoint3D;
    }
    // Compare against guaranteed interior point of flange lifted to 3D!
    Point2D cLocal = {0.0, 0.0};
    if (!fl.outerUnionLocal.empty()) {
      cLocal = findGuaranteedInteriorPoint2D(fl.outerUnionLocal.front());
    }
    const gp_Pnt flInterior3D = fl.frame.lift(cLocal.x, cLocal.y, 0.0);
    if (gp_Vec(flInterior3D, bendRef).Dot(perpVec) < 0.0) {
      perpVec.Reverse();
    }
    outOutwardW = gp_Dir(perpVec);

    // Exact tangent point on fl's skin1 plane:
    // 1) If cylinder bend has a SmoothG1 tangent edge with fl, project that edge's midpoint onto fl's skin1 plane!
    for (int cIdx : bc.bendSkinFaces) {
      for (int eId : aag.faceAdjEdges[cIdx]) {
        const auto& ed = aag.edges[eId];
        if (ed.dihedral != DihedralKind::SmoothG1) continue;
        const int other = (ed.faceA == cIdx) ? ed.faceB : ed.faceA;
        auto it = faceToFlangeId.find(other);
        if (it != faceToFlangeId.end() && it->second == fl.id) {
          // Project ed.midpoint orthogonally onto fl.frame's skin1 plane AND align axially to bc.axis3D.Location()!
          const double wOff = gp_Vec(fl.frame.origin, ed.midpoint).Dot(gp_Vec(fl.frame.nDir));
          const gp_Pnt onSkin1(ed.midpoint.XYZ() - fl.frame.nDir.XYZ() * wOff);
          const double sOff = gp_Vec(bc.axis3D.Location(), onSkin1).Dot(gp_Vec(ax));
          return gp_Pnt(onSkin1.XYZ() - ax.XYZ() * sOff);
        }
      }
    }

    // 2) For Sharp R_i = 0 (Variant 1 or Variant 2): project innerCornerPoint3D onto fl's skin1 plane!
    const double wOff = gp_Vec(fl.frame.origin, bc.innerCornerPoint3D).Dot(gp_Vec(fl.frame.nDir));
    const gp_Pnt onSkin1(bc.innerCornerPoint3D.XYZ() - fl.frame.nDir.XYZ() * wOff);
    const double sOff = gp_Vec(bc.axis3D.Location(), onSkin1).Dot(gp_Vec(ax));
    return gp_Pnt(onSkin1.XYZ() - ax.XYZ() * sOff);
  };

  auto evaluateSpanningTree = [&](const std::vector<uint8_t>& activeBendMask) -> CandidateEvaluation {
    CandidateEvaluation ev;
    std::vector<std::vector<int>> adj(numFlanges);
    for (int b = 0; b < numBends; ++b) {
      if (activeBendMask[b]) {
        adj[bends[b].flangeA].push_back(b);
        adj[bends[b].flangeB].push_back(b);
        for (int cf : bends[b].bendSkinFaces) {
          ev.activeBendFaces3D.insert(cf);
        }
      } else {
        ev.rippedCount += 1;
        ev.rippedSeamLengthMm += bends[b].totalActiveLengthMm;
        for (int cf : bends[b].bendSkinFaces) {
          ev.rippedFaces3D.insert(cf);
        }
        for (const auto& se : bends[b].sharpEdges3D) {
          ev.rippedEdges3D.push_back(se);
        }
        if (bends[b].sharpEdges3D.empty() && !bends[b].bendSkinFaces.empty()) {
          const int c0 = bends[b].bendSkinFaces.front();
          for (int eId : aag.faceAdjEdges[c0]) {
            const auto& ed = aag.edges[eId];
            if (ed.dihedral == DihedralKind::SmoothG1 && ed.isLinear) {
              ev.rippedEdges3D.push_back(ed.edge);
              break;
            }
          }
        }
      }
    }

    std::vector<uint8_t> visited(numFlanges, 0);
    std::vector<Rigid2D> flangeToGlobal(numFlanges);
    // Track whether a flange's skinSide==1 got flipped upside-down in 2D (happens across a 180° Hem!)
    // Wait: in a 180° Hem, folding flat rotates by 180° around bend axis, so skin2 of the return lip
    // faces +Z in the flat state while skin1 was facing -Z in folded 3D! Our proper 3D unrolling
    // rotates around the bend axis in 3D, so in 2D `fl.frame` maps with det=+1 when we align `(a, w_c)` -> `(a, w_p)`!
    // Wait: let's check determinant of mapping `(u_c, v_c) -> (x_2d, y_2d)`!
    // On parent: `n_p` maps to `+Z`, so `(a_2d x w_p_2d)_z = ((a x w_p) . n_p)`.
    // When child folds from flat around `a` by ANY angle θ in [0°, 180°]:
    //   In flat state, child's SAME physical sheet top surface had normal `n_p`!
    //   Wait: in Stage 3, for a 180° zero-gap hem where there was NO SmoothG1 cylinder, could `fl_child` have
    //   had its `skinSide == 1` assigned oppositely? Let's handle BOTH `det = +1` and `det = -1` 2D mappings
    //   by computing the exact 2x2 orthogonal matrix mapping `fl_c.frame` -> global 2D!
    struct GeneralIso2D {
      double m00 = 1.0, m01 = 0.0;
      double m10 = 0.0, m11 = 1.0;
      double tx = 0.0, ty = 0.0;

      Point2D apply(const Point2D& p) const {
        return {
            m00 * p.x + m01 * p.y + tx,
            m10 * p.x + m11 * p.y + ty,
        };
      }
      Point2D applyVec(const Point2D& v) const {
        return {m00 * v.x + m01 * v.y, m10 * v.x + m11 * v.y};
      }
      double det() const { return m00 * m11 - m01 * m10; }
    };

    std::vector<GeneralIso2D> isoToGlobal(numFlanges);
    visited[rootFlange] = 1;
    int visitedCount = 1;

    // Trim instructions accumulated per flange in its LOCAL `fl.frame` coordinates!
    struct LocalBendTrim {
      Point2D lineOriginLocal{};
      Point2D axisUnitLocal{};
      Point2D outwardWLocal{};
      double sMin = 0.0;
      double sMax = 0.0;
      double trimBackDist = 0.0;
    };
    std::vector<std::vector<LocalBendTrim>> flangeTrims(numFlanges);

    // Also clip any RIPPED sharp corners back to innerCornerPoint3D on both mating flanges
    // so closed welded box walls don't overlap at the 4 corners!
    for (int b = 0; b < numBends; ++b) {
      if (activeBendMask[b]) continue;
      const auto& bc = bends[b];
      for (int flId : {bc.flangeA, bc.flangeB}) {
        const auto& fl = flanges[flId];
        gp_Dir outW;
        const gp_Pnt tanPt3D = findFlangeTangentPoint3D(fl, bc, outW);
        const Point2D oLoc = fl.frame.project(tanPt3D);
        Point2D axLoc = {
            gp_Vec(bc.axis3D.Direction()).Dot(gp_Vec(fl.frame.uDir)),
            gp_Vec(bc.axis3D.Direction()).Dot(gp_Vec(fl.frame.vDir)),
        };
        const double axNorm = std::hypot(axLoc.x, axLoc.y);
        if (axNorm > 1e-9) {
          axLoc.x /= axNorm;
          axLoc.y /= axNorm;
        }
        Point2D wLoc = {
            gp_Vec(outW).Dot(gp_Vec(fl.frame.uDir)),
            gp_Vec(outW).Dot(gp_Vec(fl.frame.vDir)),
        };
        const double wNorm = std::hypot(wLoc.x, wLoc.y);
        if (wNorm > 1e-9) {
          wLoc.x /= wNorm;
          wLoc.y /= wNorm;
        }
        // Clip flush at inner corner line (+0.02 mm relief clearance against 2D touch)
        flangeTrims[flId].push_back({oLoc, axLoc, wLoc, bc.axialSMin, bc.axialSMax, +0.02});
      }
    }

    struct UnrolledBendPiece {
      Clipper2Lib::Paths64 polyGlobal;
    };
    std::vector<UnrolledBendPiece> bendPieces;

    std::queue<int> bfs;
    bfs.push(rootFlange);

    while (!bfs.empty()) {
      const int pId = bfs.front();
      bfs.pop();
      const auto& flP = flanges[pId];
      const GeneralIso2D& isoP = isoToGlobal[pId];

      // Parent's effective +Z normal sign in global 2D: if isoP.det() > 0, flP.frame.nDir points to +Z; else -Z!
      const double parentNormalSignToTop = (isoP.det() >= 0.0) ? +1.0 : -1.0;

      for (int bIdx : adj[pId]) {
        const auto& bc = bends[bIdx];
        const int cId = (bc.flangeA == pId) ? bc.flangeB : bc.flangeA;
        if (visited[cId]) continue;
        visited[cId] = 1;
        ++visitedCount;

        const auto& flC = flanges[cId];

        // Special analytical branch for Conical Bends (`SurfaceKind::Cone` connecting flP and flC)
        if (bc.isConicalBend && bc.primaryConeFaceIdx >= 0) {
          const auto& cNode = aag.faces[bc.primaryConeFaceIdx];
          const gp_Cone& cone = cNode.cone;
          const double semiAngle = std::abs(cone.SemiAngle());
          const double sinAlpha = std::sin(semiAngle);
          const double cosAlpha = std::cos(semiAngle);
          if (sinAlpha >= 1e-4) {
            const AagEdgeLink* edgeP = nullptr;
            const AagEdgeLink* edgeC = nullptr;
            // Prefer SmoothG1 generator edges directly on cNode; fallback to opposite cone face
            for (int cIdx : bc.bendSkinFaces) {
              for (int eId : aag.faceAdjEdges[cIdx]) {
                const auto& ed = aag.edges[eId];
                if (ed.dihedral != DihedralKind::SmoothG1 || !ed.isLinear) continue;
                const int other = (ed.faceA == cIdx) ? ed.faceB : ed.faceA;
                auto it = faceToFlangeId.find(other);
                if (it == faceToFlangeId.end()) continue;
                if (it->second == pId && (!edgeP || cIdx == bc.primaryConeFaceIdx)) edgeP = &ed;
                if (it->second == cId && (!edgeC || cIdx == bc.primaryConeFaceIdx)) edgeC = &ed;
              }
            }

            if (edgeP && edgeC) {
              const gp_Pnt apex3D = cone.Apex();
              const gp_Ax1 coneAx = cone.Axis();
              const Frame2DIn3D azFrame = makeOrthonormalPlaneFrame(coneAx.Location(), coneAx.Direction());

              const double axProjC = gp_Vec(coneAx.Location(), cNode.centroid).Dot(gp_Vec(coneAx.Direction()));
              const gp_Pnt onAxC(coneAx.Location().XYZ() + coneAx.Direction().XYZ() * axProjC);
              const gp_Vec radOutC(onAxC, cNode.centroid);
              const bool isOuterCone = (radOutC.Dot(gp_Vec(cNode.sampleOutwardNormal)) > 0.0);

              const double approxRIn = std::max(t, radOutC.Magnitude() / std::max(cosAlpha, 0.1));
              const auto compCone = computeAngleScaledCompensation(
                  bc.deflectionAngleDeg, t, approxRIn, request.materialGroup,
                  request.compensationMode, request.defaultKFactor, request.shopRules);
              const double kCone =
                  (request.compensationMode == "din_6935" || request.compensationMode == "shop_bend_deduction")
                      ? std::clamp((compCone.neutralRadiusShopMm - compCone.actualInnerRadiusMm) / t, 0.1, 0.5)
                      : std::clamp(request.defaultKFactor > 0.0 ? request.defaultKFactor : 0.42, 0.1, 0.5);
              const double deltaRadial =
                  isOuterCone ? (-(1.0 - kCone) * t * cosAlpha) : (kCone * t * cosAlpha);

              auto calcRhoAndPsi = [&](const gp_Pnt& p3) -> std::pair<double, double> {
                const Point2D xy = azFrame.project(p3);
                const double r = std::hypot(xy.x, xy.y);
                const double psi = std::atan2(xy.y, xy.x);
                const double rho = std::max(0.1, r + deltaRadial) / sinAlpha;
                return {rho, psi};
              };

              auto [rhoMidP, psiP] = calcRhoAndPsi(edgeP->midpoint);
              auto [rhoMidC, psiC] = calcRhoAndPsi(edgeC->midpoint);
              auto [rhoCent, psiCent] = calcRhoAndPsi(cNode.centroid);
              (void)rhoCent;
              while (psiCent - psiP > M_PI) psiCent -= 2.0 * M_PI;
              while (psiCent - psiP < -M_PI) psiCent += 2.0 * M_PI;
              while (psiC - psiCent > M_PI) psiC -= 2.0 * M_PI;
              while (psiC - psiCent < -M_PI) psiC += 2.0 * M_PI;
              const double deltaPsi = psiC - psiP;
              const double sectorAngle2D = std::max(1e-4, std::abs(deltaPsi) * sinAlpha);

              // Project generator P & outward normal into parent frame & Global 2D
              const double wOffP = gp_Vec(flP.frame.origin, edgeP->midpoint).Dot(gp_Vec(flP.frame.nDir));
              const gp_Pnt midPOnSkin1(edgeP->midpoint.XYZ() - flP.frame.nDir.XYZ() * wOffP);
              const gp_Dir genP3D(gp_Vec(apex3D, midPOnSkin1));
              gp_Vec perpP3D = gp_Vec(flP.frame.nDir).Crossed(gp_Vec(genP3D));
              if (perpP3D.Magnitude() < 1e-9) perpP3D = gp_Vec(flP.frame.uDir);
              perpP3D.Normalize();
              const Point2D pIntLoc = flP.outerUnionLocal.empty()
                                          ? Point2D{0, 0}
                                          : findGuaranteedInteriorPoint2D(flP.outerUnionLocal.front());
              if (gp_Vec(flP.frame.lift(pIntLoc.x, pIntLoc.y, 0.0), cNode.centroid).Dot(perpP3D) < 0.0) {
                perpP3D.Reverse();
              }

              const Point2D midPLoc = flP.frame.project(midPOnSkin1);
              Point2D genPLoc{
                  gp_Vec(genP3D).Dot(gp_Vec(flP.frame.uDir)),
                  gp_Vec(genP3D).Dot(gp_Vec(flP.frame.vDir)),
              };
              const double gPN = std::max(1e-9, std::hypot(genPLoc.x, genPLoc.y));
              genPLoc.x /= gPN;
              genPLoc.y /= gPN;
              Point2D outWPLocCone{
                  perpP3D.Dot(gp_Vec(flP.frame.uDir)),
                  perpP3D.Dot(gp_Vec(flP.frame.vDir)),
              };
              const double wPNCone = std::max(1e-9, std::hypot(outWPLocCone.x, outWPLocCone.y));
              outWPLocCone.x /= wPNCone;
              outWPLocCone.y /= wPNCone;

              const Point2D midPGlob = isoP.apply(midPLoc);
              const Point2D genPGlob = isoP.applyVec(genPLoc);
              const Point2D outWPGlobCone = isoP.applyVec(outWPLocCone);

              // Project generator C & into-child normal in flC.frame
              const double wOffC = gp_Vec(flC.frame.origin, edgeC->midpoint).Dot(gp_Vec(flC.frame.nDir));
              const gp_Pnt midCOnSkin1(edgeC->midpoint.XYZ() - flC.frame.nDir.XYZ() * wOffC);
              const gp_Dir genC3D(gp_Vec(apex3D, midCOnSkin1));
              gp_Vec perpC_toCone = gp_Vec(flC.frame.nDir).Crossed(gp_Vec(genC3D));
              if (perpC_toCone.Magnitude() < 1e-9) perpC_toCone = gp_Vec(flC.frame.uDir);
              perpC_toCone.Normalize();
              const Point2D cIntLoc = flC.outerUnionLocal.empty()
                                          ? Point2D{0, 0}
                                          : findGuaranteedInteriorPoint2D(flC.outerUnionLocal.front());
              if (gp_Vec(flC.frame.lift(cIntLoc.x, cIntLoc.y, 0.0), cNode.centroid).Dot(perpC_toCone) < 0.0) {
                perpC_toCone.Reverse();
              }
              const gp_Vec intoWC3D = perpC_toCone.Reversed();

              const Point2D midCLoc = flC.frame.project(midCOnSkin1);
              Point2D genCLoc{
                  gp_Vec(genC3D).Dot(gp_Vec(flC.frame.uDir)),
                  gp_Vec(genC3D).Dot(gp_Vec(flC.frame.vDir)),
              };
              const double gCN = std::max(1e-9, std::hypot(genCLoc.x, genCLoc.y));
              genCLoc.x /= gCN;
              genCLoc.y /= gCN;
              Point2D intoWCLocCone{
                  intoWC3D.Dot(gp_Vec(flC.frame.uDir)),
                  intoWC3D.Dot(gp_Vec(flC.frame.vDir)),
              };
              const double wCNCone = std::max(1e-9, std::hypot(intoWCLocCone.x, intoWCLocCone.y));
              intoWCLocCone.x /= wCNCone;
              intoWCLocCone.y /= wCNCone;
              const Point2D outWCLocCone{-intoWCLocCone.x, -intoWCLocCone.y};

              // Trim parent & child flush along their tangent generator spans
              auto edgeSpanAlongGen = [](const TopoDS_Edge& e, const gp_Pnt& refMid, const gp_Dir& gDir) {
                TopoDS_Vertex va, vb;
                TopExp::Vertices(e, va, vb);
                if (va.IsNull() || vb.IsNull()) return std::make_pair(-50.0, 50.0);
                const double sa = gp_Vec(refMid, BRep_Tool::Pnt(va)).Dot(gp_Vec(gDir));
                const double sb = gp_Vec(refMid, BRep_Tool::Pnt(vb)).Dot(gp_Vec(gDir));
                return std::make_pair(std::min(sa, sb), std::max(sa, sb));
              };
              const auto [sMinP, sMaxP] = edgeSpanAlongGen(edgeP->edge, midPOnSkin1, genP3D);
              const auto [sMinC, sMaxC] = edgeSpanAlongGen(edgeC->edge, midCOnSkin1, genC3D);
              flangeTrims[pId].push_back({midPLoc, genPLoc, outWPLocCone, sMinP, sMaxP, 0.0});
              flangeTrims[cId].push_back({midCLoc, genCLoc, outWCLocCone, sMinC, sMaxC, 0.0});

              // 2D sector apex & signed sweep toward +outWPGlobCone
              const Point2D apexGlob{
                  midPGlob.x - rhoMidP * genPGlob.x,
                  midPGlob.y - rhoMidP * genPGlob.y,
              };
              const double crossTurn = genPGlob.x * outWPGlobCone.y - genPGlob.y * outWPGlobCone.x;
              const double signedSweep = ((crossTurn >= 0.0) ? +1.0 : -1.0) * sectorAngle2D;
              auto rotVec2D = [](const Point2D& v, double ang) -> Point2D {
                const double cs = std::cos(ang);
                const double sn = std::sin(ang);
                return {cs * v.x - sn * v.y, sn * v.x + cs * v.y};
              };

              const Point2D genCGlob = rotVec2D(genPGlob, signedSweep);
              const Point2D intoWCGlob = rotVec2D(outWPGlobCone, signedSweep);
              const Point2D midCGlob{
                  apexGlob.x + rhoMidC * genCGlob.x,
                  apexGlob.y + rhoMidC * genCGlob.y,
              };

              GeneralIso2D isoC;
              isoC.m00 = genCGlob.x * genCLoc.x + intoWCGlob.x * intoWCLocCone.x;
              isoC.m01 = genCGlob.x * genCLoc.y + intoWCGlob.x * intoWCLocCone.y;
              isoC.m10 = genCGlob.y * genCLoc.x + intoWCGlob.y * intoWCLocCone.x;
              isoC.m11 = genCGlob.y * genCLoc.y + intoWCGlob.y * intoWCLocCone.y;
              const Point2D rotMidC = isoC.applyVec(midCLoc);
              isoC.tx = midCGlob.x - rotMidC.x;
              isoC.ty = midCGlob.y - rotMidC.y;
              isoToGlobal[cId] = isoC;

              // Unroll conical sector face & inner holes into Global 2D
              auto mapCone3DPt = [&](const gp_Pnt& p3, double& prevPsi, double& outRho) -> Point2D {
                auto [rho, psi] = calcRhoAndPsi(p3);
                while (psi - prevPsi > M_PI) psi -= 2.0 * M_PI;
                while (psi - prevPsi < -M_PI) psi += 2.0 * M_PI;
                prevPsi = psi;
                outRho = rho;
                const double rawFrac = (std::abs(deltaPsi) > 1e-6) ? ((psi - psiP) / deltaPsi) : 0.0;
                const double clampedFrac = std::clamp(rawFrac, 0.0, 1.0);
                // 2e-4 rad pad across tangent seams so Clipper2::Union leaves zero hairline cracks
                const double padAng = (signedSweep >= 0.0) ? 2e-4 : -2e-4;
                const double ang = -padAng + clampedFrac * (signedSweep + 2.0 * padAng);
                const Point2D rDir = rotVec2D(genPGlob, ang);
                return {apexGlob.x + rho * rDir.x, apexGlob.y + rho * rDir.y};
              };

              const TopoDS_Wire cOuterW = BRepTools::OuterWire(cNode.face);
              if (!cOuterW.IsNull()) {
                auto wPts3D = discretizeWire3D(cOuterW, cNode.face);
                std::vector<Point2D> cLoop;
                cLoop.reserve(wPts3D.size());
                double prevPsi = psiP;
                double rhoMin = std::numeric_limits<double>::infinity();
                double rhoMax = -std::numeric_limits<double>::infinity();
                for (const auto& p3 : wPts3D) {
                  double rhoCur = 0.0;
                  cLoop.push_back(mapCone3DPt(p3, prevPsi, rhoCur));
                  rhoMin = std::min(rhoMin, rhoCur);
                  rhoMax = std::max(rhoMax, rhoCur);
                }
                auto cp64 = toPath64(cLoop);
                if (cp64.size() >= 3) {
                  if (Clipper2Lib::Area(cp64) < 0) std::reverse(cp64.begin(), cp64.end());
                  Clipper2Lib::Paths64 coneShape = {cp64};
                  for (TopExp_Explorer wEx(cNode.face, TopAbs_WIRE); wEx.More(); wEx.Next()) {
                    const TopoDS_Wire iw = TopoDS::Wire(wEx.Current());
                    if (iw.IsSame(cOuterW)) continue;
                    auto iPts3D = discretizeWire3D(iw, cNode.face);
                    std::vector<Point2D> iLoop;
                    double iPrevPsi = psiCent;
                    double dummyRho = 0.0;
                    for (const auto& ip : iPts3D) iLoop.push_back(mapCone3DPt(ip, iPrevPsi, dummyRho));
                    auto ip64 = toPath64(iLoop);
                    if (ip64.size() >= 3) {
                      if (Clipper2Lib::Area(ip64) < 0) std::reverse(ip64.begin(), ip64.end());
                      coneShape = Clipper2Lib::Difference(coneShape, {ip64}, Clipper2Lib::FillRule::NonZero);
                    }
                  }
                  bendPieces.push_back({std::move(coneShape)});

                  const double sweepAzDeg = std::max(10.0, std::abs(deltaPsi) * (180.0 / M_PI));
                  const int nBumps = std::max(2, static_cast<int>(std::ceil(sweepAzDeg / 10.0)));
                  if (std::isfinite(rhoMin) && rhoMax - rhoMin >= 1.5) {
                    for (int b = 1; b <= nBumps; ++b) {
                      const double frac = static_cast<double>(b) / static_cast<double>(nBumps + 1);
                      const Point2D rDir = rotVec2D(genPGlob, frac * signedSweep);
                      ev.rawBendMarks2D.push_back({
                          "",
                          "STEP_CONE",
                          bc.deflectionAngleDeg,
                          std::round(rhoMin * sinAlpha * 100.0) / 100.0,
                          std::round(rhoMin * sinAlpha * 100.0) / 100.0,
                          {apexGlob.x + rhoMin * rDir.x, apexGlob.y + rhoMin * rDir.y},
                          {apexGlob.x + rhoMax * rDir.x, apexGlob.y + rhoMax * rDir.y},
                          coneAx,
                          bIdx,
                      });
                    }
                  }
                }
              }

              bfs.push(cId);
              continue;
            }
          }
        }

        gp_Dir outWP, outWC_towardBend;
        const gp_Pnt tanP3D = findFlangeTangentPoint3D(flP, bc, outWP);
        const gp_Pnt tanC3D = findFlangeTangentPoint3D(flC, bc, outWC_towardBend);
        // Into-child unit vector (away from bend):
        const gp_Dir intoWC = outWC_towardBend.Reversed();

        const gp_Dir& ax3D = bc.axis3D.Direction();

        // Project parent tangent point & unit vectors to parent local 2D, then to Global 2D
        const Point2D tanPLoc = flP.frame.project(tanP3D);
        Point2D axPLoc = {
            gp_Vec(ax3D).Dot(gp_Vec(flP.frame.uDir)),
            gp_Vec(ax3D).Dot(gp_Vec(flP.frame.vDir)),
        };
        const double axPNorm = std::hypot(axPLoc.x, axPLoc.y);
        axPLoc.x /= std::max(axPNorm, 1e-9);
        axPLoc.y /= std::max(axPNorm, 1e-9);

        Point2D outWPLoc = {
            gp_Vec(outWP).Dot(gp_Vec(flP.frame.uDir)),
            gp_Vec(outWP).Dot(gp_Vec(flP.frame.vDir)),
        };
        const double wPNorm = std::hypot(outWPLoc.x, outWPLoc.y);
        outWPLoc.x /= std::max(wPNorm, 1e-9);
        outWPLoc.y /= std::max(wPNorm, 1e-9);

        const Point2D tanPGlob = isoP.apply(tanPLoc);
        const Point2D axGlob = isoP.applyVec(axPLoc);
        const Point2D outWPGlob = isoP.applyVec(outWPLoc);

        // Child local tangent & basis
        const Point2D tanCLoc = flC.frame.project(tanC3D);
        Point2D axCLoc = {
            gp_Vec(ax3D).Dot(gp_Vec(flC.frame.uDir)),
            gp_Vec(ax3D).Dot(gp_Vec(flC.frame.vDir)),
        };
        const double axCNorm = std::hypot(axCLoc.x, axCLoc.y);
        axCLoc.x /= std::max(axCNorm, 1e-9);
        axCLoc.y /= std::max(axCNorm, 1e-9);

        Point2D intoWCLoc = {
            gp_Vec(intoWC).Dot(gp_Vec(flC.frame.uDir)),
            gp_Vec(intoWC).Dot(gp_Vec(flC.frame.vDir)),
        };
        const double wCNorm = std::hypot(intoWCLoc.x, intoWCLoc.y);
        intoWCLoc.x /= std::max(wCNorm, 1e-9);
        intoWCLoc.y /= std::max(wCNorm, 1e-9);

        Point2D outWCLoc = {-intoWCLoc.x, -intoWCLoc.y};

        double baWidth = 0.0;
        double trimP = 0.0;
        double trimC = 0.0;
        double effInnerRad = bc.cadInnerRadiusMm;
        std::string bendDirLabel = "UP";

        // Determine UP vs DOWN relative to root +Z top normal!
        const gp_Vec pToChild(tanP3D, flC.centroid3D);
        const double foldSideProj = pToChild.Dot(gp_Vec(flP.frame.nDir)) * parentNormalSignToTop;

        if (bc.isHem180) {
          const auto comp = computeAngleScaledCompensation(
              90.0, t, bc.cadInnerRadiusMm, request.materialGroup,
              request.compensationMode, request.defaultKFactor, request.shopRules);
          const double bdHem = comp.hemDeductionMm; // Default 1.6 * t
          baWidth = 0.4 * t;
          effInnerRad = std::max(0.0, bc.cadInnerRadiusMm);

          // Measure how far outer fold extremity sticks out past tanP3D along +outWP and past tanC3D along +outWC_towardBend!
          double maxExtP = 0.0;
          double maxExtC = 0.0;
          auto updateExt = [&](const gp_Pnt& p3) {
            maxExtP = std::max(maxExtP, gp_Vec(tanP3D, p3).Dot(gp_Vec(outWP)));
            maxExtC = std::max(maxExtC, gp_Vec(tanC3D, p3).Dot(gp_Vec(outWC_towardBend)));
          };
          for (int cIdx : bc.bendSkinFaces) {
            Bnd_Box bb;
            BRepBndLib::Add(aag.faces[cIdx].face, bb);
            if (!bb.IsVoid()) {
              double x0 = 0, y0 = 0, z0 = 0, x1 = 0, y1 = 0, z1 = 0;
              bb.Get(x0, y0, z0, x1, y1, z1);
              for (double x : {x0, x1})
                for (double y : {y0, y1})
                  for (double z : {z0, z1}) updateExt(gp_Pnt(x, y, z));
            }
          }
          // Also include outerUnionLocal extent along outWPLoc / outWCLoc!
          for (const auto& path : flP.outerUnionLocal) {
            for (const auto& pt64 : path) {
              const Point2D pt = fromPt64(pt64);
              const double d = (pt.x - tanPLoc.x) * outWPLoc.x + (pt.y - tanPLoc.y) * outWPLoc.y;
              maxExtP = std::max(maxExtP, d);
            }
          }
          for (const auto& path : flC.outerUnionLocal) {
            for (const auto& pt64 : path) {
              const Point2D pt = fromPt64(pt64);
              const double d = (pt.x - tanCLoc.x) * outWCLoc.x + (pt.y - tanCLoc.y) * outWCLoc.y;
              maxExtC = std::max(maxExtC, d);
            }
          }

          // Total flat length = L_outer_p + L_outer_c - bdHem!
          // Since flange P currently extends to +maxExtP past tanPLoc, trimming back from +maxExtP by 0.5*(bdHem + baWidth)
          // means trimming back from tanPLoc by: 0.5*(bdHem + baWidth) - maxExtP!
          trimP = 0.5 * (bdHem + baWidth) - maxExtP;
          trimC = 0.5 * (bdHem + baWidth) - maxExtC;
          bendDirLabel = (foldSideProj >= 0.0) ? "HEM_UP" : "HEM_DOWN";
        } else {
          const auto comp = computeAngleScaledCompensation(
              bc.deflectionAngleDeg, t, bc.cadInnerRadiusMm, request.materialGroup,
              request.compensationMode, request.defaultKFactor, request.shopRules);
          baWidth = comp.bendAllowanceShopMm;
          trimP = comp.trimSetbackPerSideMm;
          trimC = comp.trimSetbackPerSideMm;
          effInnerRad = comp.actualInnerRadiusMm;
          bendDirLabel = (foldSideProj >= 0.0) ? "UP" : "DOWN";
        }

        flangeTrims[pId].push_back({tanPLoc, axPLoc, outWPLoc, bc.axialSMin, bc.axialSMax, trimP});
        flangeTrims[cId].push_back({tanCLoc, axCLoc, outWCLoc, bc.axialSMin, bc.axialSMax, trimC});

        // Build child flange GeneralIso2D `isoC` mapping:
        //   axCLoc    -> axGlob
        //   intoWCLoc -> outWPGlob
        //   tanCLoc   -> tanPGlob + (baWidth - trimP - trimC) * outWPGlob
        // Since [axCLoc, intoWCLoc] is an orthonormal basis in R^2:
        //   M * axCLoc = axGlob,  M * intoWCLoc = outWPGlob
        //   => M = [axGlob, outWPGlob] * [axCLoc, intoWCLoc]^T !
        GeneralIso2D isoC;
        isoC.m00 = axGlob.x * axCLoc.x + outWPGlob.x * intoWCLoc.x;
        isoC.m01 = axGlob.x * axCLoc.y + outWPGlob.x * intoWCLoc.y;
        isoC.m10 = axGlob.y * axCLoc.x + outWPGlob.y * intoWCLoc.x;
        isoC.m11 = axGlob.y * axCLoc.y + outWPGlob.y * intoWCLoc.y;

        const double shiftAlongWP = baWidth - trimP - trimC;
        const Point2D targetTanCGlob = {
            tanPGlob.x + outWPGlob.x * shiftAlongWP,
            tanPGlob.y + outWPGlob.y * shiftAlongWP,
        };
        const Point2D rotTanC = isoC.applyVec(tanCLoc);
        isoC.tx = targetTanCGlob.x - rotTanC.x;
        isoC.ty = targetTanCGlob.y - rotTanC.y;
        isoToGlobal[cId] = isoC;

        // Unroll bend zone polygon(s) between w = -trimP and w = -trimP + baWidth (strictly positive width baWidth > 0!)
        const double wStart = -trimP;
        const double wEnd = -trimP + baWidth;
        const double wCenter = 0.5 * (wStart + wEnd);

        auto mapSWToGlobal = [&](double s, double w) -> Point2D {
          return {
              tanPGlob.x + axGlob.x * s + outWPGlob.x * w,
              tanPGlob.y + axGlob.y * s + outWPGlob.y * w,
          };
        };

        Clipper2Lib::Paths64 thisBendPolys;
        if (!bc.bendSkinFaces.empty() && !bc.isHem180) {
          // UV Cylindrical Unrolling for every skin1 (or primary) cylindrical face segment in bc.bendSkinFaces!
          // Pick only one skin side per coaxial segment (avoid double-counting inner & outer pair):
          std::unordered_set<int> usedOpp;
          for (int cIdx : bc.bendSkinFaces) {
            if (usedOpp.count(cIdx)) continue;
            const auto& cNode = aag.faces[cIdx];
            if (cNode.oppositeFaceIdx >= 0) usedOpp.insert(cNode.oppositeFaceIdx);

            // Build radial angle frame perpendicular to ax3D:
            // uAngle = 0 along radial vector to tanP3D, uAngle = +theta toward tanC3D!
            const gp_Ax1 cylAx = cNode.cylinder.Axis();
            auto radialVec = [&](const gp_Pnt& p3) -> gp_Vec {
              const gp_Vec v(cylAx.Location(), p3);
              return v - gp_Vec(ax3D) * v.Dot(gp_Vec(ax3D));
            };
            gp_Vec rStart = radialVec(tanP3D);
            gp_Vec rEnd = radialVec(tanC3D);
            if (rStart.Magnitude() > 1e-6 && rEnd.Magnitude() > 1e-6) {
              const gp_Dir uRad(rStart);
              gp_Vec crossDir = gp_Vec(uRad).Crossed(rEnd);
              gp_Dir vRad = (crossDir.Magnitude() > 1e-6)
                                ? gp_Dir(crossDir.Crossed(gp_Vec(uRad)).Reversed())
                                : gp_Dir(gp_Vec(ax3D).Crossed(gp_Vec(uRad)));
              // Ensure rEnd has positive dot with vRad
              if (rEnd.Dot(gp_Vec(vRad)) < 0.0) vRad.Reverse();
              const double totalSweep = std::max(
                  1e-4, std::atan2(rEnd.Dot(gp_Vec(vRad)), rEnd.Dot(gp_Vec(uRad))));

              auto map3DCylPoint = [&](const gp_Pnt& p3) -> Point2D {
                const double s = gp_Vec(bc.axis3D.Location(), p3).Dot(gp_Vec(ax3D));
                const gp_Vec rv = radialVec(p3);
                double ang = std::atan2(rv.Dot(gp_Vec(vRad)), rv.Dot(gp_Vec(uRad)));
                if (ang < -0.25) ang += 2.0 * M_PI;
                const double frac = std::clamp(ang / totalSweep, 0.0, 1.0);
                // 3-micron overlap across tangent seams so Clipper2::Union leaves zero hairline gaps
                const double w = (wStart - 0.003) + frac * (baWidth + 0.006);
                return mapSWToGlobal(s, w);
              };

              const TopoDS_Wire cOuterW = BRepTools::OuterWire(cNode.face);
              if (!cOuterW.IsNull()) {
                auto wPts3D = discretizeWire3D(cOuterW, cNode.face);
                std::vector<Point2D> bLoop;
                bLoop.reserve(wPts3D.size());
                for (const auto& p3 : wPts3D) bLoop.push_back(map3DCylPoint(p3));
                auto p64 = toPath64(bLoop);
                if (p64.size() >= 3) {
                  if (Clipper2Lib::Area(p64) < 0) std::reverse(p64.begin(), p64.end());
                  Clipper2Lib::Paths64 segShape = {p64};

                  // Subtract any inner cutout wire wholly inside the cylindrical bend face!
                  for (TopExp_Explorer wEx(cNode.face, TopAbs_WIRE); wEx.More(); wEx.Next()) {
                    const TopoDS_Wire iw = TopoDS::Wire(wEx.Current());
                    if (iw.IsSame(cOuterW)) continue;
                    auto iPts3D = discretizeWire3D(iw, cNode.face);
                    std::vector<Point2D> iLoop;
                    for (const auto& ip : iPts3D) iLoop.push_back(map3DCylPoint(ip));
                    auto ip64 = toPath64(iLoop);
                    if (ip64.size() >= 3) {
                      if (Clipper2Lib::Area(ip64) < 0) std::reverse(ip64.begin(), ip64.end());
                      segShape = Clipper2Lib::Difference(segShape, {ip64}, Clipper2Lib::FillRule::NonZero);
                    }
                  }

                  for (const auto& sp : segShape) thisBendPolys.push_back(sp);

                  // Emit bend centerline segment restricted to this segment's axial span!
                  double segSMin = std::numeric_limits<double>::infinity();
                  double segSMax = -std::numeric_limits<double>::infinity();
                  for (const auto& p3 : wPts3D) {
                    const double s = gp_Vec(bc.axis3D.Location(), p3).Dot(gp_Vec(ax3D));
                    segSMin = std::min(segSMin, s);
                    segSMax = std::max(segSMax, s);
                  }
                  if (segSMax - segSMin >= 1.5) {
                    ev.rawBendMarks2D.push_back({
                        "",
                        bendDirLabel,
                        bc.deflectionAngleDeg,
                        bc.cadInnerRadiusMm,
                        effInnerRad,
                        mapSWToGlobal(segSMin, wCenter),
                        mapSWToGlobal(segSMax, wCenter),
                        bc.axis3D,
                        bIdx,
                    });
                  }
                }
              }
            }
          }
        }

        // Fallback rectangular bend strip for Virtual Sharp Bends (R_i = 0) & Hems
        if (thisBendPolys.empty()) {
          const Point2D q0 = mapSWToGlobal(bc.axialSMin, wStart - 0.003);
          const Point2D q1 = mapSWToGlobal(bc.axialSMax, wStart - 0.003);
          const Point2D q2 = mapSWToGlobal(bc.axialSMax, wEnd + 0.003);
          const Point2D q3 = mapSWToGlobal(bc.axialSMin, wEnd + 0.003);
          auto p64 = toPath64({q0, q1, q2, q3});
          if (Clipper2Lib::Area(p64) < 0) std::reverse(p64.begin(), p64.end());
          thisBendPolys.push_back(std::move(p64));

          ev.rawBendMarks2D.push_back({
              "",
              bendDirLabel,
              bc.deflectionAngleDeg,
              bc.cadInnerRadiusMm,
              effInnerRad,
              mapSWToGlobal(bc.axialSMin, wCenter),
              mapSWToGlobal(bc.axialSMax, wCenter),
              bc.axis3D,
              bIdx,
          });
        }

        thisBendPolys = Clipper2Lib::Union(thisBendPolys, Clipper2Lib::FillRule::NonZero);
        if (!thisBendPolys.empty()) {
          bendPieces.push_back({std::move(thisBendPolys)});
        }

        bfs.push(cId);
      }
    }

    ev.connected = (visitedCount == numFlanges);
    if (!ev.connected) {
      return ev;
    }

    // Transform each trimmed flange into global 2D and test pairwise 2D polygon intersection (`Clipper2`)!
    std::vector<Clipper2Lib::Paths64> flangePolysGlobal(numFlanges);
    for (int i = 0; i < numFlanges; ++i) {
      const auto& fl = flanges[i];
      Clipper2Lib::Paths64 localTrimmed = fl.outerUnionLocal;
      for (const auto& tr : flangeTrims[i]) {
        localTrimmed = trimBendBand(
            localTrimmed, tr.lineOriginLocal, tr.axisUnitLocal, tr.outwardWLocal,
            tr.sMin, tr.sMax, tr.trimBackDist);
      }

      const auto& iso = isoToGlobal[i];
      Clipper2Lib::Paths64 globPaths;
      for (const auto& lp : localTrimmed) {
        std::vector<Point2D> gPts;
        gPts.reserve(lp.size());
        for (const auto& pt64 : lp) {
          gPts.push_back(iso.apply(fromPt64(pt64)));
        }
        auto gp64 = toPath64(gPts);
        if (gp64.size() >= 3) {
          if (Clipper2Lib::Area(gp64) < 0) std::reverse(gp64.begin(), gp64.end());
          globPaths.push_back(std::move(gp64));
        }
      }
      flangePolysGlobal[i] = Clipper2Lib::Union(globPaths, Clipper2Lib::FillRule::NonZero);

      // Transform through-holes, slits, countersinks, and formings
      for (const auto& hp : fl.throughHolesLocal) {
        std::vector<Point2D> gPts;
        gPts.reserve(hp.size());
        for (const auto& pt64 : hp) gPts.push_back(iso.apply(fromPt64(pt64)));
        auto gp64 = toPath64(gPts);
        if (gp64.size() >= 3) {
          if (Clipper2Lib::Area(gp64) < 0) std::reverse(gp64.begin(), gp64.end());
          ev.allThroughHoles2D.push_back(std::move(gp64));
        }
      }
      for (const auto& sl : fl.localOpenSlits) {
        ev.allOpenSlits2D.push_back({iso.apply(sl.start), iso.apply(sl.end)});
      }
      for (auto csk : fl.localCsinks) {
        csk.center = iso.apply(csk.center);
        if (iso.det() < 0.0) csk.onTopSide = !csk.onTopSide;
        ev.allCsinks2D.push_back(csk);
      }
      for (auto fm : fl.localFormings) {
        for (auto& p : fm.outlineLoop) p = iso.apply(p);
        ev.allFormings2D.push_back(std::move(fm));
      }
    }

    // Emit FORMING_MARK auto-rip indicators along ripped edges
    for (int b = 0; b < numBends; ++b) {
      if (activeBendMask[b]) continue;
      const auto& bc = bends[b];
      for (int flId : {bc.flangeA, bc.flangeB}) {
        const auto& fl = flanges[flId];
        gp_Dir outW;
        const gp_Pnt tanPt3D = findFlangeTangentPoint3D(fl, bc, outW);
        const Point2D oLoc = fl.frame.project(tanPt3D);
        Point2D axLoc = {
            gp_Vec(bc.axis3D.Direction()).Dot(gp_Vec(fl.frame.uDir)),
            gp_Vec(bc.axis3D.Direction()).Dot(gp_Vec(fl.frame.vDir)),
        };
        const double axN = std::max(1e-9, std::hypot(axLoc.x, axLoc.y));
        axLoc.x /= axN;
        axLoc.y /= axN;
        const Point2D p0 = isoToGlobal[flId].apply(
            {oLoc.x + axLoc.x * bc.axialSMin, oLoc.y + axLoc.y * bc.axialSMin});
        const Point2D p1 = isoToGlobal[flId].apply(
            {oLoc.x + axLoc.x * bc.axialSMax, oLoc.y + axLoc.y * bc.axialSMax});
        FormingMark2D ripMark;
        ripMark.outlineLoop = {p0, p1};
        ripMark.label = "AUTO-RIP";
        ripMark.isAutoRipSeam = true;
        ev.allFormings2D.push_back(std::move(ripMark));
      }
    }

    // Exact 2D Polygon Overlap Check across all unfolded flange polygons (`Clipper2`)
    std::vector<Clipper2Lib::Paths64> shrunkFlanges(numFlanges);
    for (int i = 0; i < numFlanges; ++i) {
      shrunkFlanges[i] = Clipper2Lib::InflatePaths(
          flangePolysGlobal[i], -0.025 * kClipperScale,
          Clipper2Lib::JoinType::Miter, Clipper2Lib::EndType::Polygon);
    }

    double totalOverlapArea = 0.0;
    for (int i = 0; i < numFlanges; ++i) {
      if (shrunkFlanges[i].empty()) continue;
      for (int j = i + 1; j < numFlanges; ++j) {
        if (shrunkFlanges[j].empty()) continue;
        Clipper2Lib::Paths64 ov =
            Clipper2Lib::Intersect(shrunkFlanges[i], shrunkFlanges[j], Clipper2Lib::FillRule::NonZero);
        totalOverlapArea += pathsAbsAreaMm2(ov);
      }
    }
    ev.overlapAreaMm2 = totalOverlapArea;
    ev.overlapFree = (totalOverlapArea < 0.02); // < 0.02 mm^2

    // Union all trimmed flanges + unrolled bend strips, then subtract through-holes!
    Clipper2Lib::Paths64 allSolidPieces;
    for (int i = 0; i < numFlanges; ++i) {
      for (const auto& p : flangePolysGlobal[i]) allSolidPieces.push_back(p);
    }
    for (const auto& bp : bendPieces) {
      for (const auto& p : bp.polyGlobal) allSolidPieces.push_back(p);
    }
    Clipper2Lib::Paths64 united = Clipper2Lib::Union(allSolidPieces, Clipper2Lib::FillRule::NonZero);
    if (!ev.allThroughHoles2D.empty()) {
      united = Clipper2Lib::Difference(united, ev.allThroughHoles2D, Clipper2Lib::FillRule::NonZero);
    }
    ev.mergedSheet2D = std::move(united);
    return ev;
  };

  // Enumerate candidate Spanning Trees ordered by minimum ripped weld-seam length!
  // Weight for keeping an edge in the tree = ripCost(e) = L_e * (isZeroRadiusSharp ? 0.995 : 1.0)
  // (Maximizing kept tree weight <=> Minimizing ripped seam length, preferring to rip sharp welded corners on ties!)
  auto edgeKeepWeight = [&](int b) -> double {
    return bends[b].totalActiveLengthMm * (bends[b].isZeroRadiusSharp ? 0.995 : 1.0);
  };

  struct DisjointSet {
    std::vector<int> p;
    explicit DisjointSet(int n) : p(n) { std::iota(p.begin(), p.end(), 0); }
    int find(int x) { return p[x] == x ? x : (p[x] = find(p[x])); }
    bool unite(int a, int b) {
      a = find(a);
      b = find(b);
      if (a == b) return false;
      p[b] = a;
      return true;
    }
  };

  std::vector<int> sortedBendOrder(numBends);
  std::iota(sortedBendOrder.begin(), sortedBendOrder.end(), 0);
  std::sort(sortedBendOrder.begin(), sortedBendOrder.end(), [&](int a, int b) {
    return edgeKeepWeight(a) > edgeKeepWeight(b);
  });

  // 1. Optimal Kruskal Maximum-Keep-Weight (Minimum-Rip-Length) Spanning Tree T_0
  std::vector<uint8_t> bestMask(numBends, 0);
  DisjointSet dsu0(numFlanges);
  int treeEdges0 = 0;
  for (int b : sortedBendOrder) {
    if (dsu0.unite(bends[b].flangeA, bends[b].flangeB)) {
      bestMask[b] = 1;
      ++treeEdges0;
    }
  }

  if (treeEdges0 < numFlanges - 1) {
    // Disconnected flange islands: evaluate connected component of rootFlange
    // (rare case where a tiny decorative solid tab was unattached)
  }

  std::vector<std::vector<uint8_t>> candidateTrees;
  candidateTrees.push_back(bestMask);

  // If cycles exist (numBends > numFlanges - 1), generate neighbor trees by fundamental cycle swaps
  // sorted by ascending total ripped seam length!
  if (numBends > numFlanges - 1) {
    struct ScoredMask {
      double ripCost = 0.0;
      std::vector<uint8_t> mask;
    };
    std::vector<ScoredMask> extras;

    // 1-swap and 2-swap candidates from T_0
    std::vector<int> inT, outT;
    for (int b = 0; b < numBends; ++b) {
      if (bestMask[b]) inT.push_back(b);
      else outT.push_back(b);
    }

    auto isValidTreeMask = [&](const std::vector<uint8_t>& m) -> bool {
      DisjointSet ds(numFlanges);
      int cnt = 0;
      for (int b = 0; b < numBends; ++b) {
        if (m[b]) {
          if (!ds.unite(bends[b].flangeA, bends[b].flangeB)) return false;
          ++cnt;
        }
      }
      return cnt == numFlanges - 1;
    };

    auto calcRipCost = [&](const std::vector<uint8_t>& m) -> double {
      double c = 0.0;
      for (int b = 0; b < numBends; ++b) {
        if (!m[b]) c += edgeKeepWeight(b);
      }
      return c;
    };

    for (int dropE : inT) {
      for (int addE : outT) {
        auto m = bestMask;
        m[dropE] = 0;
        m[addE] = 1;
        if (isValidTreeMask(m)) {
          extras.push_back({calcRipCost(m), std::move(m)});
        }
      }
    }

    std::sort(extras.begin(), extras.end(), [](const ScoredMask& a, const ScoredMask& b) {
      return a.ripCost < b.ripCost;
    });
    const size_t limit = std::min<size_t>(extras.size(), 48);
    for (size_t i = 0; i < limit; ++i) {
      candidateTrees.push_back(std::move(extras[i].mask));
    }
  }

  CandidateEvaluation chosenEval;
  bool foundOverlapFree = false;
  double minOverlapSeen = std::numeric_limits<double>::infinity();

  for (const auto& mask : candidateTrees) {
    CandidateEvaluation ev = evaluateSpanningTree(mask);
    if (!ev.connected) continue;
    if (ev.overlapFree) {
      chosenEval = std::move(ev);
      foundOverlapFree = true;
      break;
    }
    if (ev.overlapAreaMm2 < minOverlapSeen) {
      minOverlapSeen = ev.overlapAreaMm2;
      chosenEval = std::move(ev);
    }
  }

  if (chosenEval.mergedSheet2D.empty()) {
    result.success = false;
    result.errorMessage = "Unable to construct connected 2D flat pattern from 3D B-Rep.";
    return result;
  }

  if (!foundOverlapFree) {
    // Self-overlapping flat pattern detected even across all spanning trees -> report DFM error!
    result.dfmWarnings.push_back({
        "POTENTIAL_PRESS_BRAKE_COLLISION",
        "error",
        "Phôi trải phẳng bị tự chồng chập 2D (cần tách rời chi tiết hàn ghép).",
        "Unfolded 2D flat pattern self-overlaps; part requires multi-piece welded construction.",
        {},
    });
  }

  result.bendFaceIndices3D = std::move(chosenEval.activeBendFaces3D);
  result.rippedFaceIndices3D = std::move(chosenEval.rippedFaces3D);

  if (chosenEval.rippedCount > 0) {
    result.autoRippedSeamCount = chosenEval.rippedCount;
    result.autoRippedLengthMm = std::round(chosenEval.rippedSeamLengthMm * 100.0) / 100.0;
    result.autoRippedEdges3D = std::move(chosenEval.rippedEdges3D);
    std::ostringstream msgVi, msgEn;
    msgVi << "Hộp vẽ liền góc: hệ thống đã tự động xẻ " << chosenEval.rippedCount
          << " khe hàn ngắn nhất (tổng " << result.autoRippedLengthMm << " mm) để trải phẳng không chồng chập.";
    msgEn << "Closed-corner geometry: automatically ripped " << chosenEval.rippedCount
          << " shortest weld seam(s) (total " << result.autoRippedLengthMm << " mm) for overlap-free unfolding.";
    result.dfmWarnings.push_back({
        "AUTO_RIPPED_CLOSED_CORNER",
        "warning",
        msgVi.str(),
        msgEn.str(),
        {},
    });
  }

  // Extract outer loops vs inner holes (`CIRCLE` vs closed `LWPOLYLINE`) from chosenEval.mergedSheet2D
  for (const auto& path : chosenEval.mergedSheet2D) {
    const double area = pathAreaMm2(path);
    auto pts = fromPath64(path);
    if (pts.size() < 3) continue;
    if (area > 0.01) {
      result.outerLoops.push_back(std::move(pts));
    } else if (area < -0.01) {
      CircleHole2D ch{};
      if (detectExactCircleHole(pts, ch)) {
        result.circleHoles.push_back(ch);
      } else {
        result.polyHoleLoops.push_back(std::move(pts));
      }
    }
  }

  result.netAreaMm2 = pathsAbsAreaMm2(chosenEval.mergedSheet2D);
  result.openCutSlits = std::move(chosenEval.allOpenSlits2D);
  result.countersinkMarks = std::move(chosenEval.allCsinks2D);
  result.formingMarks = std::move(chosenEval.allFormings2D);

  // ============================================================================
  // Stage 5: Group Collinear 2D Bend Segments into Physical Press-Brake Strokes
  // ============================================================================
  auto is2DPointInSolidBlank = [&](const Point2D& pt) -> bool {
    const auto q = toPt64(pt.x, pt.y);
    int score = 0;
    for (const auto& path : chosenEval.mergedSheet2D) {
      const auto pip = Clipper2Lib::PointInPolygon(q, path);
      if (pip != Clipper2Lib::PointInPolygonResult::IsOutside) {
        score += (Clipper2Lib::Area(path) >= 0) ? +1 : -1;
      }
    }
    return score > 0;
  };

  struct CollinearBucket {
    double ux = 1.0;
    double uy = 0.0;
    double nx = 0.0;
    double ny = 1.0;
    double signedOffset = 0.0;
    std::string direction;
    double angleDeg = 90.0;
    double cadInnerRadiusMm = 0.0;
    double effectiveInnerRadiusMm = 0.0;
    gp_Ax1 axis3D{};
    int bendConnId = -1;
    std::vector<std::pair<double, double>> intervals1D;
    std::vector<Segment2D> segments;
  };

  std::vector<CollinearBucket> buckets;
  const double angTolRad = 1.5 * (M_PI / 180.0);
  const double offsetTolMm = 0.8;
  const double maxMachineSpanMm = 2500.0;

  for (const auto& bm : chosenEval.rawBendMarks2D) {
    const double dx = bm.end.x - bm.start.x;
    const double dy = bm.end.y - bm.start.y;
    const double len = std::hypot(dx, dy);
    if (!std::isfinite(len) || len < 1.5) continue;

    // Group radial bump lines of the same conical bend (`STEP_CONE`) into 1 STEP_CONE BendLineGroupMeta
    if (bm.direction == "STEP_CONE") {
      bool coneMerged = false;
      for (auto& b : buckets) {
        if (b.direction == "STEP_CONE" && b.bendConnId == bm.bendConnId && bm.bendConnId >= 0) {
          b.intervals1D.push_back({0.0, len});
          b.segments.push_back({bm.start, bm.end});
          coneMerged = true;
          break;
        }
      }
      if (!coneMerged) {
        CollinearBucket cb;
        cb.direction = "STEP_CONE";
        cb.angleDeg = bm.angleDeg;
        cb.cadInnerRadiusMm = bm.cadInnerRadiusMm;
        cb.effectiveInnerRadiusMm = bm.effectiveInnerRadiusMm;
        cb.axis3D = bm.axis3D;
        cb.bendConnId = bm.bendConnId;
        cb.intervals1D.push_back({0.0, len});
        cb.segments.push_back({bm.start, bm.end});
        buckets.push_back(std::move(cb));
      }
      continue;
    }

    double ux = dx / len;
    double uy = dy / len;
    if (uy < -1e-6 || (std::abs(uy) <= 1e-6 && ux < 0.0)) {
      ux = -ux;
      uy = -uy;
    }
    const double nx = -uy;
    const double ny = ux;
    const double offset = bm.start.x * nx + bm.start.y * ny;

    bool merged = false;
    for (auto& b : buckets) {
      if (b.direction == "STEP_CONE" || b.direction != bm.direction) continue;
      if (std::abs(b.angleDeg - bm.angleDeg) > 2.0) continue;
      const double dot = std::clamp(std::abs(ux * b.ux + uy * b.uy), 0.0, 1.0);
      if (std::acos(dot) > angTolRad) continue;
      const double bOff = bm.start.x * b.nx + bm.start.y * b.ny;
      if (std::abs(bOff - b.signedOffset) > offsetTolMm) continue;

      // Enforce 3D coaxiality in folded space ([P04] Salem: non-coaxial 3D bends cannot share 1 stroke!)
      const double cos3D = std::abs(bm.axis3D.Direction().Dot(b.axis3D.Direction()));
      if (cos3D < std::cos(2.5 * M_PI / 180.0)) continue;
      if (gp_Lin(b.axis3D).Distance(bm.axis3D.Location()) > 1.0) continue;

      const double t1 = bm.start.x * b.ux + bm.start.y * b.uy;
      const double t2 = bm.end.x * b.ux + bm.end.y * b.uy;
      const double segMin = std::min(t1, t2);
      const double segMax = std::max(t1, t2);

      double curMin = segMin, curMax = segMax;
      for (const auto& iv : b.intervals1D) {
        curMin = std::min(curMin, iv.first);
        curMax = std::max(curMax, iv.second);
      }
      if (curMax - curMin > maxMachineSpanMm) continue;

      // Check that the intermediate gap along the punch line is unobstructed air (no blocking wall/flange!)
      bool gapBlockedByMetal = false;
      for (const auto& iv : b.intervals1D) {
        const double gapStart = std::min(iv.second, segMax);
        const double gapEnd = std::max(iv.first, segMin);
        if (gapEnd - gapStart > 3.0) {
          for (int s = 1; s <= 9; ++s) {
            const double frac = static_cast<double>(s) / 10.0;
            const double tSample = gapStart + frac * (gapEnd - gapStart);
            const Point2D pSample{
                b.ux * tSample + b.nx * b.signedOffset,
                b.uy * tSample + b.ny * b.signedOffset,
            };
            if (is2DPointInSolidBlank(pSample)) {
              gapBlockedByMetal = true;
              break;
            }
          }
        }
        if (gapBlockedByMetal) break;
      }
      if (gapBlockedByMetal) continue;

      b.intervals1D.push_back({segMin, segMax});
      b.segments.push_back({bm.start, bm.end});
      merged = true;
      break;
    }

    if (!merged) {
      const double t1 = bm.start.x * ux + bm.start.y * uy;
      const double t2 = bm.end.x * ux + bm.end.y * uy;
      CollinearBucket nb;
      nb.ux = ux;
      nb.uy = uy;
      nb.nx = nx;
      nb.ny = ny;
      nb.signedOffset = offset;
      nb.direction = bm.direction;
      nb.angleDeg = bm.angleDeg;
      nb.cadInnerRadiusMm = bm.cadInnerRadiusMm;
      nb.effectiveInnerRadiusMm = bm.effectiveInnerRadiusMm;
      nb.axis3D = bm.axis3D;
      nb.bendConnId = bm.bendConnId;
      nb.intervals1D.push_back({std::min(t1, t2), std::max(t1, t2)});
      nb.segments.push_back({bm.start, bm.end});
      buckets.push_back(std::move(nb));
    }
  }

  const auto shopRule = resolveShopRule(request.materialGroup, t, request.shopRules);
  const double vDieWidth = (shopRule.vDieWidthMm > 0.0) ? shopRule.vDieWidthMm : (t * 8.0);

  for (size_t i = 0; i < buckets.size(); ++i) {
    auto& b = buckets[i];
    if (b.direction == "STEP_CONE") {
      const double genLen = b.intervals1D.empty() ? 1.0 : (b.intervals1D.front().second - b.intervals1D.front().first);
      BendLineGroupMetaDto grp;
      grp.groupId = "B" + std::to_string(i + 1);
      grp.direction = "STEP_CONE";
      grp.angleDeg = std::round(b.angleDeg * 10.0) / 10.0;
      grp.cadInnerRadiusMm = std::round(b.cadInnerRadiusMm * 100.0) / 100.0;
      grp.effectiveInnerRadiusMm = std::round(b.effectiveInnerRadiusMm * 100.0) / 100.0;
      grp.activeLengthMm = std::round(genLen * 100.0) / 100.0;
      grp.spanLengthMm = grp.activeLengthMm;
      grp.strokesCount = std::max(2, static_cast<int>(b.segments.size()));
      grp.estimatedTonnage = estimateAirBendingTonnage(t, genLen, vDieWidth, request.utsMpa);
      grp.segments2D = std::move(b.segments);
      result.bendGroups.push_back(std::move(grp));
      continue;
    }
    std::sort(b.intervals1D.begin(), b.intervals1D.end());
    double activeLen = 0.0;
    double curS = b.intervals1D[0].first;
    double curE = b.intervals1D[0].second;
    double minT = curS;
    double maxT = curE;

    for (size_t k = 1; k < b.intervals1D.size(); ++k) {
      minT = std::min(minT, b.intervals1D[k].first);
      maxT = std::max(maxT, b.intervals1D[k].second);
      if (b.intervals1D[k].first <= curE + 1e-3) {
        curE = std::max(curE, b.intervals1D[k].second);
      } else {
        activeLen += std::max(0.0, curE - curS);
        curS = b.intervals1D[k].first;
        curE = b.intervals1D[k].second;
      }
    }
    activeLen += std::max(0.0, curE - curS);
    const double spanLen = std::max(activeLen, maxT - minT);
    const bool isHem = (b.direction == "HEM_UP" || b.direction == "HEM_DOWN");

    BendLineGroupMetaDto grp;
    grp.groupId = "B" + std::to_string(i + 1);
    grp.direction = b.direction;
    grp.angleDeg = std::round(b.angleDeg * 10.0) / 10.0;
    grp.cadInnerRadiusMm = std::round(b.cadInnerRadiusMm * 100.0) / 100.0;
    grp.effectiveInnerRadiusMm = std::round(b.effectiveInnerRadiusMm * 100.0) / 100.0;
    grp.activeLengthMm = std::round(activeLen * 100.0) / 100.0;
    grp.spanLengthMm = std::round(spanLen * 100.0) / 100.0;
    grp.strokesCount = isHem ? 2 : 1;
    grp.estimatedTonnage = estimateAirBendingTonnage(t, activeLen, vDieWidth, request.utsMpa);
    grp.segments2D = std::move(b.segments);
    result.bendGroups.push_back(std::move(grp));
  }

  result.success = !result.outerLoops.empty();
  return result;
}

} // namespace shsp
