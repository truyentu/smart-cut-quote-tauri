#include "shsp_stages.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepBndLib.hxx>
#include <BRepGProp.hxx>
#include <Bnd_Box.hxx>
#include <GProp_GProps.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <NCollection_IndexedMap.hxx>
#include <ShapeUpgrade_UnifySameDomain.hxx>
#include <TopAbs_ShapeEnum.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Mat.hxx>
#include <math_Jacobi.hxx>
#include <math_Matrix.hxx>
#include <math_Vector.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <iomanip>
#include <sstream>

namespace shsp {

namespace {

TopoDS_Shape unifySameDomainSafe(const TopoDS_Shape& input) {
  try {
    ShapeUpgrade_UnifySameDomain unifier(input, true, true, false);
    unifier.SetLinearTolerance(1e-3);
    unifier.SetAngularTolerance(1e-3);
    unifier.Build();
    if (!unifier.Shape().IsNull()) {
      return unifier.Shape();
    }
  } catch (...) {
    // Fallback to original shape if UnifySameDomain encounters singular surface edge
  }
  return input;
}

BodyInvariantSignature computeBodySignature(const TopoDS_Shape& shape, bool isClosedSolid) {
  BodyInvariantSignature sig;

  GProp_GProps sProps;
  BRepGProp::SurfaceProperties(shape, sProps);
  sig.surfaceAreaMm2 = std::max(0.0, sProps.Mass());

  if (isClosedSolid) {
    GProp_GProps vProps;
    BRepGProp::VolumeProperties(shape, vProps);
    sig.volumeMm3 = std::abs(vProps.Mass());
  }

  NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> faceMap;
  TopExp::MapShapes(shape, TopAbs_FACE, faceMap);

  struct RawFaceSample {
    gp_Pnt centroid;
    double area = 0.0;
  };
  std::vector<RawFaceSample> samples;
  samples.reserve(faceMap.Extent());

  double totalArea = 0.0;
  gp_XYZ weightedSum(0.0, 0.0, 0.0);

  for (int i = 1; i <= faceMap.Extent(); ++i) {
    const TopoDS_Face& f = TopoDS::Face(faceMap(i));
    GProp_GProps fp;
    BRepGProp::SurfaceProperties(f, fp);
    const double area = std::max(0.0, fp.Mass());
    if (area <= 1e-9) continue;
    const gp_Pnt c = fp.CentreOfMass();
    samples.push_back({c, area});
    weightedSum += c.XYZ() * area;
    totalArea += area;
  }

  if (totalArea <= 1e-9) {
    totalArea = 1.0;
  }
  sig.areaCentroid = gp_Pnt(weightedSum / totalArea);

  // Build symmetric 3x3 area-weighted centroid covariance matrix (unscaled mm^2 first)
  math_Matrix cov(1, 3, 1, 3, 0.0);
  for (const auto& s : samples) {
    const double w = s.area / totalArea;
    const gp_XYZ d = s.centroid.XYZ() - sig.areaCentroid.XYZ();
    const double coords[3] = {d.X(), d.Y(), d.Z()};
    for (int r = 1; r <= 3; ++r) {
      for (int c = 1; c <= 3; ++c) {
        cov(r, c) += w * coords[r - 1] * coords[c - 1];
      }
    }
  }

  // Fallback to surface inertia tensor if all face centroids coincide (e.g. concentric sphere/cylinder)
  const double rawTrace = cov(1, 1) + cov(2, 2) + cov(3, 3);
  if (rawTrace < 1e-8) {
    const gp_Mat inertia = sProps.MatrixOfInertia();
    for (int r = 1; r <= 3; ++r) {
      for (int c = 1; c <= 3; ++c) {
        cov(r, c) = inertia.Value(r, c) / std::max(sig.surfaceAreaMm2, 1.0);
      }
    }
  }

  math_Jacobi jacobi(cov);
  struct EigPair {
    double val;
    gp_Vec vec;
  };
  std::array<EigPair, 3> eig;
  if (jacobi.IsDone()) {
    for (int k = 1; k <= 3; ++k) {
      math_Vector v(1, 3);
      jacobi.Vector(k, v);
      gp_Vec gv(v(1), v(2), v(3));
      if (gv.Magnitude() < 1e-12) {
        gv = (k == 1) ? gp_Vec(1, 0, 0) : (k == 2 ? gp_Vec(0, 1, 0) : gp_Vec(0, 0, 1));
      }
      eig[k - 1] = {std::max(0.0, jacobi.Value(k)), gv.Normalized()};
    }
  } else {
    eig[0] = {1.0, gp_Vec(1, 0, 0)};
    eig[1] = {1.0, gp_Vec(0, 1, 0)};
    eig[2] = {1.0, gp_Vec(0, 0, 1)};
  }

  std::sort(eig.begin(), eig.end(), [](const EigPair& a, const EigPair& b) {
    return a.val < b.val;
  });

  // Enforce right-handed orthonormal frame: (e1 x e2) . e3 = +1
  gp_Vec e1 = eig[0].vec.Normalized();
  gp_Vec e2 = eig[1].vec - e1 * (eig[1].vec.Dot(e1));
  if (e2.Magnitude() < 1e-9) {
    gp_Vec fallback = (std::abs(e1.X()) < 0.8) ? gp_Vec(1, 0, 0) : gp_Vec(0, 1, 0);
    e2 = fallback - e1 * fallback.Dot(e1);
  }
  e2.Normalize();
  gp_Vec e3 = e1.Crossed(e2).Normalized();

  sig.covEigenvalues = {eig[0].val, eig[1].val, eig[2].val};
  sig.pcaAxes = {gp_Dir(e1), gp_Dir(e2), gp_Dir(e3)};
  sig.scaleLc = std::sqrt(std::max(1e-9, eig[0].val + eig[1].val + eig[2].val));

  const double maxEig = std::max({eig[0].val, eig[1].val, eig[2].val, 1e-12});
  sig.hasDistinctAxes =
      (std::abs(eig[1].val - eig[0].val) > 1e-4 * maxEig) &&
      (std::abs(eig[2].val - eig[1].val) > 1e-4 * maxEig);

  // Compute normalized third-order moments m_k, pseudo-scalar C, and SO(3)-invariant radial triple product
  std::array<double, 3> num{0.0, 0.0, 0.0};
  std::array<double, 3> den{0.0, 0.0, 0.0};
  gp_Vec vRad1(0.0, 0.0, 0.0);
  gp_Vec vRad2(0.0, 0.0, 0.0);
  gp_Vec vRad4(0.0, 0.0, 0.0);

  sig.localFaceCentroids.reserve(samples.size());
  for (const auto& s : samples) {
    const double w = s.area / totalArea;
    const gp_Vec rel(sig.areaCentroid, s.centroid);
    const double p1 = rel.Dot(e1);
    const double p2 = rel.Dot(e2);
    const double p3 = rel.Dot(e3);
    sig.localFaceCentroids.push_back({gp_Pnt(p1, p2, p3), s.area});

    const double u[3] = {p1 / sig.scaleLc, p2 / sig.scaleLc, p3 / sig.scaleLc};
    const double r2 = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
    const double r1 = std::sqrt(r2);
    const gp_Vec uVec(u[0], u[1], u[2]);
    vRad1 += uVec * (w * r1);
    vRad2 += uVec * (w * r2);
    vRad4 += uVec * (w * r2 * r2);

    for (int k = 0; k < 3; ++k) {
      const double uk3 = u[k] * u[k] * u[k];
      num[k] += w * uk3;
      den[k] += w * std::abs(uk3);
    }
  }

  for (int k = 0; k < 3; ++k) {
    sig.thirdMoments[k] = (den[k] > 1e-12) ? (num[k] / den[k]) : 0.0;
  }
  sig.handednessC = sig.thirdMoments[0] * sig.thirdMoments[1] * sig.thirdMoments[2];
  sig.radialDetHandedness = vRad1.Crossed(vRad2).Dot(vRad4);

  // Canonical 3D bounding box aligned to world / PCA
  Bnd_Box worldBox;
  BRepBndLib::Add(shape, worldBox);
  if (!worldBox.IsVoid()) {
    double xmin = 0, ymin = 0, zmin = 0, xmax = 0, ymax = 0, zmax = 0;
    worldBox.Get(xmin, ymin, zmin, xmax, ymax, zmax);
    std::array<double, 3> dims{
        std::max(0.0, xmax - xmin),
        std::max(0.0, ymax - ymin),
        std::max(0.0, zmax - zmin)};
    std::sort(dims.begin(), dims.end(), std::greater<double>());
    sig.canonicalBbox = {
        std::round(dims[0] * 100.0) / 100.0,
        std::round(dims[1] * 100.0) / 100.0,
        std::round(dims[2] * 100.0) / 100.0};
  }

  return sig;
}

bool areScalarInvariantsCompatible(const BodyInvariantSignature& a, const BodyInvariantSignature& b) {
  const double areaDen = std::max({a.surfaceAreaMm2, b.surfaceAreaMm2, 1e-6});
  if (std::abs(a.surfaceAreaMm2 - b.surfaceAreaMm2) / areaDen > 3e-4) {
    return false;
  }
  if (a.volumeMm3 > 1e-4 && b.volumeMm3 > 1e-4) {
    const double volDen = std::max(a.volumeMm3, b.volumeMm3);
    if (std::abs(a.volumeMm3 - b.volumeMm3) / volDen > 6e-4) {
      return false;
    }
  }
  const double eigScale = std::max({a.covEigenvalues[2], b.covEigenvalues[2], 1e-9});
  for (int k = 0; k < 3; ++k) {
    if (std::abs(a.covEigenvalues[k] - b.covEigenvalues[k]) / eigScale > 8e-4) {
      return false;
    }
  }
  return true;
}

// Tests whether applying 3x3 orthogonal matrix M (in PCA coordinates) maps `src` face cloud onto `dst` face cloud.
bool matchesFaceCloudUnderLinearMap(
    const BodyInvariantSignature& dst,
    const BodyInvariantSignature& src,
    const std::array<std::array<double, 3>, 3>& M) {
  if (dst.localFaceCentroids.size() != src.localFaceCentroids.size()) {
    return false;
  }
  const size_t n = dst.localFaceCentroids.size();
  if (n == 0) return true;

  const double posTol = std::max(0.08, 2e-3 * dst.scaleLc);
  const double posTol2 = posTol * posTol;

  std::vector<uint8_t> used(n, 0);
  for (const auto& [sp, sArea] : src.localFaceCentroids) {
    const double tx = M[0][0] * sp.X() + M[0][1] * sp.Y() + M[0][2] * sp.Z();
    const double ty = M[1][0] * sp.X() + M[1][1] * sp.Y() + M[1][2] * sp.Z();
    const double tz = M[2][0] * sp.X() + M[2][1] * sp.Y() + M[2][2] * sp.Z();

    int bestIdx = -1;
    double bestDist2 = posTol2;
    for (size_t j = 0; j < n; ++j) {
      if (used[j]) continue;
      const double dArea = dst.localFaceCentroids[j].second;
      if (std::abs(sArea - dArea) / std::max({sArea, dArea, 1e-6}) > 2e-3) continue;
      const gp_Pnt& dp = dst.localFaceCentroids[j].first;
      const double dx = tx - dp.X();
      const double dy = ty - dp.Y();
      const double dz = tz - dp.Z();
      const double d2 = dx * dx + dy * dy + dz * dz;
      if (d2 <= bestDist2) {
        bestDist2 = d2;
        bestIdx = static_cast<int>(j);
      }
    }
    if (bestIdx < 0) {
      return false;
    }
    used[bestIdx] = 1;
  }
  return true;
}

std::vector<std::array<std::array<double, 3>, 3>> buildCandidateOrthogonalMaps(
    const BodyInvariantSignature& dst,
    const BodyInvariantSignature& src,
    bool properRotationsOnly) {
  const int targetDet = properRotationsOnly ? +1 : -1;
  std::vector<std::array<std::array<double, 3>, 3>> maps;

  // Base 8 signed axis flips: diag(s1, s2, s3)
  for (int s1 : {+1, -1}) {
    for (int s2 : {+1, -1}) {
      for (int s3 : {+1, -1}) {
        if (s1 * s2 * s3 == targetDet) {
          maps.push_back({{
              {static_cast<double>(s1), 0.0, 0.0},
              {0.0, static_cast<double>(s2), 0.0},
              {0.0, 0.0, static_cast<double>(s3)},
          }});
        }
      }
    }
  }

  // Handle degenerate in-plane eigenvalues (e.g. square plate / axisymmetric bracket where eig[0]~eig[1] or eig[1]~eig[2])
  const double maxEig = std::max(dst.covEigenvalues[2], 1e-9);
  auto addPlanarRotations = [&](int axA, int axB, int fixedAx) {
    // Test 90-deg swaps plus data-driven angles from non-central faces
    std::vector<double> angles = {0.5 * M_PI, -0.5 * M_PI, 0.25 * M_PI, -0.25 * M_PI};
    // Find furthest face centroid from axis in src and match candidate angles in dst
    double bestR = 0.0;
    double srcPhi = 0.0;
    double srcAreaRef = 0.0;
    for (const auto& [p, area] : src.localFaceCentroids) {
      const double c[3] = {p.X(), p.Y(), p.Z()};
      const double r = std::hypot(c[axA], c[axB]);
      if (r > bestR) {
        bestR = r;
        srcPhi = std::atan2(c[axB], c[axA]);
        srcAreaRef = area;
      }
    }
    if (bestR > 1e-3 * dst.scaleLc) {
      for (const auto& [p, area] : dst.localFaceCentroids) {
        if (std::abs(area - srcAreaRef) / std::max(srcAreaRef, 1e-6) > 5e-3) continue;
        const double c[3] = {p.X(), p.Y(), p.Z()};
        const double r = std::hypot(c[axA], c[axB]);
        if (std::abs(r - bestR) <= 0.1 + 5e-3 * bestR) {
          const double dstPhi = std::atan2(c[axB], c[axA]);
          angles.push_back(dstPhi - srcPhi);
          angles.push_back(dstPhi + srcPhi);
        }
      }
    }

    for (double theta : angles) {
      const double cs = std::cos(theta);
      const double sn = std::sin(theta);
      for (int flipB : {+1, -1}) {
        for (int sFixed : {+1, -1}) {
          // det of 2D block [[cs, -sn*flipB], [sn, cs*flipB]] is flipB
          const int det = flipB * sFixed;
          if (det != targetDet) continue;
          std::array<std::array<double, 3>, 3> m{{{0, 0, 0}, {0, 0, 0}, {0, 0, 0}}};
          m[fixedAx][fixedAx] = static_cast<double>(sFixed);
          m[axA][axA] = cs;
          m[axA][axB] = -sn * flipB;
          m[axB][axA] = sn;
          m[axB][axB] = cs * flipB;
          maps.push_back(m);
        }
      }
    }
  };

  if (std::abs(dst.covEigenvalues[1] - dst.covEigenvalues[0]) <= 2e-3 * maxEig) {
    addPlanarRotations(0, 1, 2);
  }
  if (std::abs(dst.covEigenvalues[2] - dst.covEigenvalues[1]) <= 2e-3 * maxEig) {
    addPlanarRotations(1, 2, 0);
  }

  return maps;
}

bool matchesUnderSO3(const BodyInvariantSignature& dst, const BodyInvariantSignature& src) {
  for (const auto& m : buildCandidateOrthogonalMaps(dst, src, true)) {
    if (matchesFaceCloudUnderLinearMap(dst, src, m)) {
      return true;
    }
  }
  return false;
}

bool matchesUnderImproperReflection(const BodyInvariantSignature& dst, const BodyInvariantSignature& src) {
  for (const auto& m : buildCandidateOrthogonalMaps(dst, src, false)) {
    if (matchesFaceCloudUnderLinearMap(dst, src, m)) {
      return true;
    }
  }
  return false;
}

bool isSelfAchiral(const BodyInvariantSignature& sig) {
  return matchesUnderImproperReflection(sig, sig);
}

std::string determineHandednessLabel(const BodyInvariantSignature& sig) {
  if (std::abs(sig.handednessC) > 1e-6) {
    return (sig.handednessC > 0.0) ? "left" : "right";
  }
  // Strictly SO(3)-invariant radial triple product det([v^(1), v^(2), v^(4)]) when one principal moment vanishes
  if (std::abs(sig.radialDetHandedness) > 1e-9) {
    return (sig.radialDetHandedness > 0.0) ? "left" : "right";
  }
  return "left";
}

uint64_t fnv1a64(const std::string& data) {
  uint64_t h = 14695981039346656037ULL;
  for (unsigned char c : data) {
    h ^= static_cast<uint64_t>(c);
    h *= 1099511628211ULL;
  }
  return h;
}

std::string formatCanonicalHash(const BodyInvariantSignature& sig) {
  auto logBucket = [](double v) -> int64_t {
    if (v <= 1e-4) return 0;
    return static_cast<int64_t>(std::llround(std::log(v) * 1000.0));
  };
  const double safeArea = std::max(sig.surfaceAreaMm2, 1e-4);
  std::ostringstream oss;
  oss << "LA:" << logBucket(safeArea)
      << "|LV:" << logBucket(sig.volumeMm3)
      << "|R1:" << static_cast<int64_t>(std::llround((sig.covEigenvalues[0] / safeArea) * 10000.0))
      << "|R2:" << static_cast<int64_t>(std::llround((sig.covEigenvalues[1] / safeArea) * 10000.0))
      << "|R3:" << static_cast<int64_t>(std::llround((sig.covEigenvalues[2] / safeArea) * 10000.0));
  const uint64_t digest = fnv1a64(oss.str());
  std::ostringstream hex;
  hex << "shsp_" << std::hex << std::setw(16) << std::setfill('0') << digest;
  return hex.str();
}

} // namespace

std::vector<UniquePartPrototype> runStage2DedupAndChirality(const std::vector<ExpandedRawBody>& rawBodies) {
  std::vector<UniquePartPrototype> prototypes;
  prototypes.reserve(rawBodies.size());

  // Cache UnifySameDomain by original TShape* when possible
  std::unordered_map<const TopoDS_TShape*, TopoDS_Shape> unifiedCache;

  for (const auto& raw : rawBodies) {
    TopoDS_Shape unified;
    const TopoDS_TShape* tptr = raw.shape.TShape().get();
    if (tptr != nullptr) {
      auto it = unifiedCache.find(tptr);
      if (it != unifiedCache.end()) {
        // Preserve orientation of raw.shape
        unified = it->second;
        if (raw.shape.Orientation() == TopAbs_REVERSED) {
          unified = unified.Reversed();
        }
      } else {
        unified = unifySameDomainSafe(raw.shape);
        unifiedCache[tptr] = unified;
      }
    } else {
      unified = unifySameDomainSafe(raw.shape);
    }

    BodyInvariantSignature sig = computeBodySignature(unified, raw.isClosedSolid);

    int identicalIdx = -1;
    int mirrorPartnerIdx = -1;

    for (size_t i = 0; i < prototypes.size(); ++i) {
      if (!areScalarInvariantsCompatible(prototypes[i].sig, sig)) {
        continue;
      }
      if (matchesUnderSO3(prototypes[i].sig, sig)) {
        identicalIdx = static_cast<int>(i);
        break;
      }
      if (mirrorPartnerIdx < 0 && matchesUnderImproperReflection(prototypes[i].sig, sig)) {
        mirrorPartnerIdx = static_cast<int>(i);
      }
    }

    if (identicalIdx >= 0) {
      prototypes[identicalIdx].bomQuantity += 1;
      continue;
    }

    UniquePartPrototype proto;
    const int nextNum = static_cast<int>(prototypes.size()) + 1;
    std::ostringstream pid;
    pid << "part_" << std::setw(3) << std::setfill('0') << nextNum;
    proto.partId = pid.str();
    proto.partName = raw.rawName;
    proto.bomQuantity = 1;
    proto.unifiedShape = unified;
    proto.sig = std::move(sig);
    proto.canonicalHash = formatCanonicalHash(proto.sig);

    if (isSelfAchiral(proto.sig)) {
      proto.chirality = "symmetric";
    } else {
      proto.chirality = determineHandednessLabel(proto.sig);
    }

    if (mirrorPartnerIdx >= 0) {
      auto& partner = prototypes[mirrorPartnerIdx];
      proto.isChiralMirrorMember = true;
      partner.isChiralMirrorMember = true;
      proto.mirrorPartnerPartId = partner.partId;
      partner.mirrorPartnerPartId = proto.partId;
      // Guarantee opposite L/R labels between verified mirror partners
      if (partner.chirality == "symmetric") {
        partner.chirality = "left";
      }
      proto.chirality = (partner.chirality == "left") ? "right" : "left";
      //share identical base canonical hash so BOM recognizes their mirror family
      proto.canonicalHash = partner.canonicalHash;
    }

    prototypes.push_back(std::move(proto));
  }

  return prototypes;
}

} // namespace shsp
