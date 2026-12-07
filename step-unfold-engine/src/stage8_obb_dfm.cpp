#include "shsp_stages.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <unordered_set>
#include <vector>

namespace shsp {

namespace {

double cross2D(const Point2D& o, const Point2D& a, const Point2D& b) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

// Monotone chain 2D Convex Hull O(N log N)
std::vector<Point2D> computeConvexHull2D(std::vector<Point2D> pts) {
  if (pts.size() <= 2) return pts;
  std::sort(pts.begin(), pts.end(), [](const Point2D& a, const Point2D& b) {
    return (a.x < b.x) || (a.x == b.x && a.y < b.y);
  });
  pts.erase(
      std::unique(pts.begin(), pts.end(), [](const Point2D& a, const Point2D& b) {
        return std::hypot(a.x - b.x, a.y - b.y) < 1e-6;
      }),
      pts.end());
  if (pts.size() <= 2) return pts;

  std::vector<Point2D> lower, upper;
  for (const auto& p : pts) {
    while (lower.size() >= 2 && cross2D(lower[lower.size() - 2], lower.back(), p) <= 0.0) {
      lower.pop_back();
    }
    lower.push_back(p);
  }
  for (auto it = pts.rbegin(); it != pts.rend(); ++it) {
    while (upper.size() >= 2 && cross2D(upper[upper.size() - 2], upper.back(), *it) <= 0.0) {
      upper.pop_back();
    }
    upper.push_back(*it);
  }
  lower.pop_back();
  upper.pop_back();
  lower.insert(lower.end(), upper.begin(), upper.end());
  return lower;
}

double findMinimumObbAngleRad(const std::vector<Point2D>& hull) {
  if (hull.size() < 2) return 0.0;

  double bestArea = std::numeric_limits<double>::infinity();
  double bestAngle = 0.0;

  // Test all hull edge directions + exact 0 deg so axis-aligned parts stay crisp at 0.0 rad
  std::vector<double> candidateAngles = {0.0};
  for (size_t i = 0; i < hull.size(); ++i) {
    const Point2D& a = hull[i];
    const Point2D& b = hull[(i + 1) % hull.size()];
    const double dx = b.x - a.x;
    const double dy = b.y - a.y;
    if (std::hypot(dx, dy) > 1e-6) {
      candidateAngles.push_back(-std::atan2(dy, dx));
    }
  }

  for (double ang : candidateAngles) {
    const double cs = std::cos(ang);
    const double sn = std::sin(ang);
    double minX = std::numeric_limits<double>::infinity();
    double maxX = -std::numeric_limits<double>::infinity();
    double minY = std::numeric_limits<double>::infinity();
    double maxY = -std::numeric_limits<double>::infinity();
    for (const auto& p : hull) {
      const double rx = cs * p.x - sn * p.y;
      const double ry = sn * p.x + cs * p.y;
      minX = std::min(minX, rx);
      maxX = std::max(maxX, rx);
      minY = std::min(minY, ry);
      maxY = std::max(maxY, ry);
    }
    const double w = std::max(0.0, maxX - minX);
    const double h = std::max(0.0, maxY - minY);
    const double area = w * h;
    // Slight preference (1e-5 relative) for 0.0 rad when tied
    if (!std::isfinite(bestArea) || area < bestArea - 1e-5 * std::max(1.0, bestArea)) {
      bestArea = area;
      bestAngle = ang;
    }
  }
  return bestAngle;
}

void transformPatternInPlace(Flat2DPartPattern& pat, double angleRad) {
  const double cs = std::cos(angleRad);
  const double sn = std::sin(angleRad);
  auto rot = [&](Point2D& p) {
    const double nx = cs * p.x - sn * p.y;
    const double ny = sn * p.x + cs * p.y;
    p.x = nx;
    p.y = ny;
  };

  for (auto& loop : pat.outerLoops)
    for (auto& p : loop) rot(p);
  for (auto& loop : pat.polyHoleLoops)
    for (auto& p : loop) rot(p);
  for (auto& c : pat.circleHoles) rot(c.center);
  for (auto& s : pat.openCutSlits) {
    rot(s.start);
    rot(s.end);
  }
  for (auto& csk : pat.countersinkMarks) rot(csk.center);
  for (auto& fm : pat.formingMarks)
    for (auto& p : fm.outlineLoop) rot(p);
  for (auto& bg : pat.bendGroups) {
    for (auto& seg : bg.segments2D) {
      rot(seg.start);
      rot(seg.end);
    }
  }

  // Compute bounds of outerLoops
  double minX = std::numeric_limits<double>::infinity();
  double maxX = -std::numeric_limits<double>::infinity();
  double minY = std::numeric_limits<double>::infinity();
  double maxY = -std::numeric_limits<double>::infinity();
  for (const auto& loop : pat.outerLoops) {
    for (const auto& p : loop) {
      minX = std::min(minX, p.x);
      maxX = std::max(maxX, p.x);
      minY = std::min(minY, p.y);
      maxY = std::max(maxY, p.y);
    }
  }
  if (!std::isfinite(minX)) return;

  // Ensure longest dimension is aligned with X-axis (`flatWidthMm >= flatHeightMm`)
  if ((maxY - minY) > (maxX - minX) + 1e-4) {
    auto rot90 = [](Point2D& p) {
      const double nx = p.y;
      const double ny = -p.x;
      p.x = nx;
      p.y = ny;
    };
    for (auto& loop : pat.outerLoops)
      for (auto& p : loop) rot90(p);
    for (auto& loop : pat.polyHoleLoops)
      for (auto& p : loop) rot90(p);
    for (auto& c : pat.circleHoles) rot90(c.center);
    for (auto& s : pat.openCutSlits) {
      rot90(s.start);
      rot90(s.end);
    }
    for (auto& csk : pat.countersinkMarks) rot90(csk.center);
    for (auto& fm : pat.formingMarks)
      for (auto& p : fm.outlineLoop) rot90(p);
    for (auto& bg : pat.bendGroups) {
      for (auto& seg : bg.segments2D) {
        rot90(seg.start);
        rot90(seg.end);
      }
    }

    minX = std::numeric_limits<double>::infinity();
    maxX = -std::numeric_limits<double>::infinity();
    minY = std::numeric_limits<double>::infinity();
    maxY = -std::numeric_limits<double>::infinity();
    for (const auto& loop : pat.outerLoops) {
      for (const auto& p : loop) {
        minX = std::min(minX, p.x);
        maxX = std::max(maxX, p.x);
        minY = std::min(minY, p.y);
        maxY = std::max(maxY, p.y);
      }
    }
  }

  // Translate to positive quadrant origin (0, 0)
  auto shift = [&](Point2D& p) {
    p.x -= minX;
    p.y -= minY;
  };
  for (auto& loop : pat.outerLoops)
    for (auto& p : loop) shift(p);
  for (auto& loop : pat.polyHoleLoops)
    for (auto& p : loop) shift(p);
  for (auto& c : pat.circleHoles) shift(c.center);
  for (auto& s : pat.openCutSlits) {
    shift(s.start);
    shift(s.end);
  }
  for (auto& csk : pat.countersinkMarks) shift(csk.center);
  for (auto& fm : pat.formingMarks)
    for (auto& p : fm.outlineLoop) shift(p);
  for (auto& bg : pat.bendGroups) {
    for (auto& seg : bg.segments2D) {
      shift(seg.start);
      shift(seg.end);
    }
  }

  pat.flatWidthMm = std::round((maxX - minX) * 1000.0) / 1000.0;
  pat.flatHeightMm = std::round((maxY - minY) * 1000.0) / 1000.0;
}

double pointToSegmentDist2D(const Point2D& p, const Point2D& a, const Point2D& b) {
  const double vx = b.x - a.x;
  const double vy = b.y - a.y;
  const double len2 = vx * vx + vy * vy;
  if (len2 < 1e-12) return std::hypot(p.x - a.x, p.y - a.y);
  const double t = std::clamp(((p.x - a.x) * vx + (p.y - a.y) * vy) / len2, 0.0, 1.0);
  return std::hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
}

bool segmentsProperlyIntersect2D(const Point2D& a, const Point2D& b, const Point2D& c, const Point2D& d) {
  auto orient = [](const Point2D& p, const Point2D& q, const Point2D& r) {
    return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  };
  const double o1 = orient(a, b, c);
  const double o2 = orient(a, b, d);
  const double o3 = orient(c, d, a);
  const double o4 = orient(c, d, b);
  return (o1 * o2 < -1e-6) && (o3 * o4 < -1e-6);
}

// 2.5D Duflou Limited Flange Extension Foil Backward Unbending Search ([P16] Fig. 9B)
struct FoilBend1D {
  double coord = 0.0;
  double signedAngleRad = 0.0; // +theta for UP, -theta for DOWN
  std::string groupId;
};

bool isParallelProfileFeasibleOnPressBrake(
    const std::vector<double>& segLengths,
    const std::vector<FoilBend1D>& bends,
    double vDieWidthMm) {
  const int k = static_cast<int>(bends.size());
  if (k <= 1 || k > 12) return true; // 0 or 1 bend never collides with punch shaft

  // Standard press-brake punch + V-die clearance check when bend `lastIdx` sits at V-die (0, 0)
  // with symmetric fold bisector pointing straight up along +Y!
  auto collidesInConfiguration = [&](int activeMask, int lastIdx) -> bool {
    const double bendAng = bends[lastIdx].signedAngleRad;
    // Note: on a press brake, the operator flips the sheet so the active bend ALWAYS folds UPWARD (+|theta|)
    // symmetrically around the +Y punch axis!
    const double flipSign = (bendAng >= 0.0) ? +1.0 : -1.0;
    const double halfFold = 0.5 * std::abs(bendAng);

    // Construct 2D polyline nodes N[0..k+1] anchored at N[lastIdx + 1] = (0, 0)
    std::vector<Point2D> nodes(k + 2, {0.0, 0.0});

    // Right chain: j = lastIdx + 1 .. k + 1
    // Starts going up-right at angle +halfFold from +X axis: dir = (cos(halfFold), sin(halfFold))
    double angR = +halfFold;
    for (int seg = lastIdx + 1; seg <= k; ++seg) {
      nodes[seg + 1] = {
          nodes[seg].x + segLengths[seg] * std::cos(angR),
          nodes[seg].y + segLengths[seg] * std::sin(angR),
      };
      if (seg < k && ((activeMask >> seg) & 1)) {
        angR += flipSign * bends[seg].signedAngleRad;
      }
    }

    // Left chain: seg = lastIdx down to 0
    // Starts going up-left at angle pi - halfFold: dir = (-cos(halfFold), sin(halfFold))
    double angL = M_PI - halfFold;
    for (int seg = lastIdx; seg >= 0; --seg) {
      nodes[seg] = {
          nodes[seg + 1].x + segLengths[seg] * std::cos(angL),
          nodes[seg + 1].y + segLengths[seg] * std::sin(angL),
      };
      if (seg > 0 && ((activeMask >> (seg - 1)) & 1)) {
        angL -= flipSign * bends[seg - 1].signedAngleRad;
      }
    }

    // 1. Check non-adjacent segment self-intersection
    for (int i = 0; i <= k; ++i) {
      for (int j = i + 2; j <= k; ++j) {
        if (segmentsProperlyIntersect2D(nodes[i], nodes[i + 1], nodes[j], nodes[j + 1])) {
          return true;
        }
      }
    }

    // 2. Check collision with Standard Gooseneck / Narrow Punch Body & Lower V-Die Beam:
    //    Punch body extends upward along X = 0 for Y in [8 mm, 160 mm] with minimal shank half-width:
    //      - Tip zone Y in [8, 25 mm]: halfWidth = 3.5 mm
    //      - Upper punch body / clamp Y in [25, 160 mm]: halfWidth = 9.0 mm
    //    Lower V-die holder block: Y < -8.0 mm for |X| < 35.0 mm (except clearance outside die)
    auto sampleCheckSeg = [&](int segIdx) -> bool {
      const Point2D& p0 = nodes[segIdx];
      const Point2D& p1 = nodes[segIdx + 1];
      const bool touchesOrigin = (segIdx == lastIdx || segIdx == lastIdx + 1);

      // Check if segment crosses X = 0 inside punch body Y in [6, 160]!
      if ((p0.x < -0.5 && p1.x > +0.5) || (p0.x > +0.5 && p1.x < -0.5)) {
        const double tCross = (0.0 - p0.x) / (p1.x - p0.x);
        const double yCross = p0.y + tCross * (p1.y - p0.y);
        if (yCross > 4.0 && yCross < 180.0) {
          return true; // Crossed straight through the punch blade!
        }
      }

      const int nSamples = 12;
      for (int s = 0; s <= nSamples; ++s) {
        if (touchesOrigin && ((segIdx == lastIdx && s >= nSamples - 2) || (segIdx == lastIdx + 1 && s <= 2))) {
          continue;
        }
        const double f = static_cast<double>(s) / static_cast<double>(nSamples);
        const double sx = p0.x + f * (p1.x - p0.x);
        const double sy = p0.y + f * (p1.y - p0.y);

        if (sy >= 10.0 && sy <= 25.0 && std::abs(sx) < 3.5) {
          return true; // Hits punch tip neck
        }
        if (sy > 25.0 && sy <= 165.0 && std::abs(sx) < 8.5) {
          return true; // Hits upper punch body / ram clamp (narrow deep U-channel collision!)
        }
        if (sy < -8.0 && std::abs(sx) < std::max(25.0, 0.8 * vDieWidthMm)) {
          return true; // Hits V-die lower holder block
        }
      }
      return false;
    };

    for (int seg = 0; seg <= k; ++seg) {
      if (sampleCheckSeg(seg)) return true;
    }
    return false;
  };

  const int fullMask = (1 << k) - 1;
  std::unordered_set<int> visitedDeadStates;

  auto canUnbendRecursive = [&](auto& self, int mask) -> bool {
    if (mask == 0) return true;
    if (visitedDeadStates.count(mask)) return false;

    for (int b = 0; b < k; ++b) {
      if (!((mask >> b) & 1)) continue;
      if (!collidesInConfiguration(mask, b)) {
        if (self(self, mask & ~(1 << b))) {
          return true;
        }
      }
    }
    visitedDeadStates.insert(mask);
    return false;
  };

  return canUnbendRecursive(canUnbendRecursive, fullMask);
}

} // namespace

void runStage8MinimumObbAndDfm(
    Flat2DPartPattern& pattern,
    const UniquePartPrototype& proto,
    const DualSkinAnalysisResult& aag,
    const StepUnfoldRequestDto& request) {
  if (!pattern.success || pattern.outerLoops.empty()) {
    return;
  }

  // 1. Orient flat blank via Rotating Calipers Minimum OBB (and lock longest OBB axis parallel to X)
  std::vector<Point2D> allOuterPts;
  for (const auto& loop : pattern.outerLoops) {
    allOuterPts.insert(allOuterPts.end(), loop.begin(), loop.end());
  }

  const auto hull = computeConvexHull2D(allOuterPts);
  const double rotAngle = findMinimumObbAngleRad(hull);
  transformPatternInPlace(pattern, rotAngle);

  // Add chiral mirror handedness warning if part belongs to a Left/Right mirror pair and has bends!
  if (proto.isChiralMirrorMember && !pattern.bendGroups.empty()) {
    bool hasMirrorWarn = false;
    for (const auto& w : pattern.dfmWarnings) {
      if (w.code == "MIRROR_PAIR_OPPOSITE_BEND_HANDEDNESS") hasMirrorWarn = true;
    }
    if (!hasMirrorWarn) {
      pattern.dfmWarnings.push_back({
          "MIRROR_PAIR_OPPOSITE_BEND_HANDEDNESS",
          "warning",
          "Cặp chi tiết đối xứng gương Trái/Phải: chiều chấn UP/DOWN đảo ngược giữa hai vế — tuyệt đối không chấn chung 1 vế!",
          "Mirrored Left/Right sheet-metal pair: bend UP/DOWN handedness is reversed between L and R parts.",
          {},
      });
    }
  }

  if (pattern.bendGroups.empty()) {
    return;
  }

  const double t = std::max(0.1, aag.detectedThicknessMm);
  const auto rule = resolveShopRule(request.materialGroup, t, request.shopRules);
  const double vDieWidth = (rule.vDieWidthMm > 0.0) ? rule.vDieWidthMm : (t * 8.0);
  const double minFlangeLenRequired = 0.5 * vDieWidth + 2.0 * t;

  // Group bends by parallel direction for Flange Length, Joggle, and 2.5D Duflou Foil checks
  struct AxisFamily {
    double ux = 1.0, uy = 0.0;
    double nx = 0.0, ny = 1.0;
    struct Member {
      size_t groupIdx;
      double offset;
      double sMin;
      double sMax;
    };
    std::vector<Member> members;
  };
  std::vector<AxisFamily> families;

  for (size_t gi = 0; gi < pattern.bendGroups.size(); ++gi) {
    const auto& bg = pattern.bendGroups[gi];
    if (bg.direction == "STEP_CONE" || bg.segments2D.empty()) continue;

    const auto& s0 = bg.segments2D.front();
    const double dx = s0.end.x - s0.start.x;
    const double dy = s0.end.y - s0.start.y;
    const double len = std::hypot(dx, dy);
    if (len < 1.0) continue;

    double ux = dx / len;
    double uy = dy / len;
    if (uy < -1e-6 || (std::abs(uy) <= 1e-6 && ux < 0.0)) {
      ux = -ux;
      uy = -uy;
    }
    const double nx = -uy;
    const double ny = ux;
    const double off = s0.start.x * nx + s0.start.y * ny;

    double sMin = std::numeric_limits<double>::infinity();
    double sMax = -std::numeric_limits<double>::infinity();
    for (const auto& seg : bg.segments2D) {
      sMin = std::min({sMin, seg.start.x * ux + seg.start.y * uy, seg.end.x * ux + seg.end.y * uy});
      sMax = std::max({sMax, seg.start.x * ux + seg.start.y * uy, seg.end.x * ux + seg.end.y * uy});
    }

    bool placed = false;
    for (auto& fam : families) {
      if (std::abs(ux * fam.ux + uy * fam.uy) > std::cos(3.0 * M_PI / 180.0)) {
        const double fOff = s0.start.x * fam.nx + s0.start.y * fam.ny;
        double fSMin = std::numeric_limits<double>::infinity();
        double fSMax = -std::numeric_limits<double>::infinity();
        for (const auto& seg : bg.segments2D) {
          fSMin = std::min({fSMin, seg.start.x * fam.ux + seg.start.y * fam.uy,
                            seg.end.x * fam.ux + seg.end.y * fam.uy});
          fSMax = std::max({fSMax, seg.start.x * fam.ux + seg.start.y * fam.uy,
                            seg.end.x * fam.ux + seg.end.y * fam.uy});
        }
        fam.members.push_back({gi, fOff, fSMin, fSMax});
        placed = true;
        break;
      }
    }
    if (!placed) {
      AxisFamily nf;
      nf.ux = ux;
      nf.uy = uy;
      nf.nx = nx;
      nf.ny = ny;
      nf.members.push_back({gi, off, sMin, sMax});
      families.push_back(std::move(nf));
    }
  }

  bool emittedShortFlange = false;
  bool emittedJoggle = false;
  bool emittedCollision = false;

  // Helper: intersect scanline `p . u == sQuery` with pattern.outerLoops to measure exact local cross-section [vLo, vHi]
  auto measureLocalCrossSectionSpan = [&](double ux,
                                          double uy,
                                          double nx,
                                          double ny,
                                          double sQuery,
                                          double vRefOffset,
                                          double fallbackMinV,
                                          double fallbackMaxV) -> std::pair<double, double> {
    std::vector<double> vHits;
    for (const auto& loop : pattern.outerLoops) {
      const size_t n = loop.size();
      if (n < 3) continue;
      for (size_t i = 0; i < n; ++i) {
        const Point2D& a = loop[i];
        const Point2D& b = loop[(i + 1) % n];
        const double sa = a.x * ux + a.y * uy;
        const double sb = b.x * ux + b.y * uy;
        if ((sa <= sQuery && sb > sQuery) || (sb <= sQuery && sa > sQuery)) {
          const double f = (sQuery - sa) / (sb - sa);
          const double va = a.x * nx + a.y * ny;
          const double vb = b.x * nx + b.y * ny;
          vHits.push_back(va + f * (vb - va));
        }
      }
    }
    std::sort(vHits.begin(), vHits.end());
    for (size_t k = 0; k + 1 < vHits.size(); k += 2) {
      if (vRefOffset >= vHits[k] - 1.5 && vRefOffset <= vHits[k + 1] + 1.5) {
        return {vHits[k], vHits[k + 1]};
      }
    }
    return {fallbackMinV, fallbackMaxV};
  };

  for (auto& fam : families) {
    // Global fallback extent along fam.n
    double globalMinProj = std::numeric_limits<double>::infinity();
    double globalMaxProj = -std::numeric_limits<double>::infinity();
    for (const auto& loop : pattern.outerLoops) {
      for (const auto& p : loop) {
        const double v = p.x * fam.nx + p.y * fam.ny;
        globalMinProj = std::min(globalMinProj, v);
        globalMaxProj = std::max(globalMaxProj, v);
      }
    }

    // Partition fam.members into axially-overlapping 1D serial chains so disjoint left/right tabs do NOT interfere!
    const size_t totalMem = fam.members.size();
    std::vector<int> compId(totalMem, -1);
    std::vector<std::vector<AxisFamily::Member>> chains;
    for (size_t i = 0; i < totalMem; ++i) {
      if (compId[i] >= 0) continue;
      const int cid = static_cast<int>(chains.size());
      std::vector<AxisFamily::Member> chain;
      std::vector<size_t> stack = {i};
      compId[i] = cid;
      while (!stack.empty()) {
        const size_t cur = stack.back();
        stack.pop_back();
        chain.push_back(fam.members[cur]);
        for (size_t nxt = 0; nxt < totalMem; ++nxt) {
          if (compId[nxt] >= 0) continue;
          const double sOverlap =
              std::min(fam.members[cur].sMax, fam.members[nxt].sMax) -
              std::max(fam.members[cur].sMin, fam.members[nxt].sMin);
          if (sOverlap > 1.0) {
            compId[nxt] = cid;
            stack.push_back(nxt);
          }
        }
      }
      std::sort(chain.begin(), chain.end(), [](const auto& a, const auto& b) {
        return a.offset < b.offset;
      });
      chains.push_back(std::move(chain));
    }

    for (const auto& chain : chains) {
      const size_t mCount = chain.size();
      std::vector<double> foilSegLengths;
      std::vector<FoilBend1D> foilBends;

      for (size_t idx = 0; idx < mCount; ++idx) {
        const auto& mem = chain[idx];
        const auto& bg = pattern.bendGroups[mem.groupIdx];
        const bool isHem = (bg.direction == "HEM_UP" || bg.direction == "HEM_DOWN");
        const auto comp = computeAngleScaledCompensation(
            isHem ? 90.0 : bg.angleDeg, t, bg.cadInnerRadiusMm,
            request.materialGroup, request.compensationMode, request.defaultKFactor, request.shopRules);
        const double halfBdApprox = isHem ? (0.8 * t)
                                          : std::max(0.0, (comp.actualInnerRadiusMm + t) *
                                                                  std::tan(0.5 * bg.angleDeg * M_PI / 180.0) -
                                                              0.5 * comp.bendAllowanceShopMm);

        const double sMid = 0.5 * (mem.sMin + mem.sMax);
        const auto [localMinProj, localMaxProj] = measureLocalCrossSectionSpan(
            fam.ux, fam.uy, fam.nx, fam.ny, sMid, mem.offset, globalMinProj, globalMaxProj);

        const double leftDist2D = (idx == 0) ? (mem.offset - localMinProj) : (mem.offset - chain[idx - 1].offset);
        const double rightDist2D =
            (idx + 1 == mCount) ? (localMaxProj - mem.offset) : (chain[idx + 1].offset - mem.offset);

        const double leftLeg3D = leftDist2D + halfBdApprox;
        const double rightLeg3D = rightDist2D + halfBdApprox;

        if (idx == 0) {
          foilSegLengths.push_back(std::max(1.0, leftDist2D));
        }
        foilSegLengths.push_back(std::max(1.0, rightDist2D));

        const double signDir = (bg.direction == "DOWN" || bg.direction == "HEM_DOWN") ? -1.0 : +1.0;
        foilBends.push_back({mem.offset, signDir * (bg.angleDeg * M_PI / 180.0), bg.groupId});

        // Check Joggle between axially overlapping adjacent parallel bends idx and idx+1
        if (idx + 1 < mCount) {
          const auto& nextBg = pattern.bendGroups[chain[idx + 1].groupIdx];
          const bool oppDir =
              ((bg.direction == "UP" && nextBg.direction == "DOWN") ||
               (bg.direction == "DOWN" && nextBg.direction == "UP"));
          if (oppDir && rightLeg3D < minFlangeLenRequired && !emittedJoggle) {
            emittedJoggle = true;
            pattern.dfmWarnings.push_back({
                "JOGGLE_OFFSET_TOOLING_REQUIRED",
                "warning",
                "Bậc chấn Z (Joggle) có khoảng cách giữa 2 đường chấn nhỏ hơn nửa khe cối V — cần khuôn chấn bậc Z chuyên dụng.",
                "Close Z-bend (joggle) web shorter than standard V-die shoulder; offset joggle tooling required.",
                {bg.groupId, nextBg.groupId},
            });
          }
        }

        // Check outer short flange along local cross-section
        if (((idx == 0 && leftLeg3D < minFlangeLenRequired) ||
             (idx + 1 == mCount && rightLeg3D < minFlangeLenRequired)) &&
            !emittedShortFlange) {
          emittedShortFlange = true;
          pattern.dfmWarnings.push_back({
              "FLANGE_SHORTER_THAN_VDIE_MIN",
              "warning",
              "Gờ chấn ngắn hơn chiều dài tối thiểu của cối V tiêu chuẩn (0.5*V + 2*t), dễ trượt lọt lòng cối.",
              "Flange length is shorter than minimum standard V-die span (0.5*V + 2*t).",
              {bg.groupId},
          });
        }
      }

      // Run 2.5D Duflou Foil Press-Brake Collision Search if >= 2 axially-overlapping parallel bends
      if (foilBends.size() >= 2 && !emittedCollision) {
        if (!isParallelProfileFeasibleOnPressBrake(foilSegLengths, foilBends, vDieWidth)) {
          emittedCollision = true;
          pattern.dfmWarnings.push_back({
              "POTENTIAL_PRESS_BRAKE_COLLISION",
              "warning",
              "Cảnh báo va chạm chày/cối (kênh U hẹp sâu hoặc gờ móc gập kín không có trình tự tháo lùi khả thi trên chày tiêu chuẩn).",
              "Potential press-brake punch/die collision detected across all unbending sequences (deep narrow channel or return flange).",
              {},
          });
        }
      }
    }
  }

  // 2. Hole-Near-Bend Distortion Check (`d_hole < 1.5*t + R_{i,actual}`)
  bool emittedHoleNearBend = false;
  for (const auto& bg : pattern.bendGroups) {
    if (bg.direction == "STEP_CONE") continue;
    const auto comp = computeAngleScaledCompensation(
        std::min(165.0, bg.angleDeg), t, bg.cadInnerRadiusMm,
        request.materialGroup, request.compensationMode, request.defaultKFactor, request.shopRules);
    const double halfBa = 0.5 * comp.bendAllowanceShopMm;
    const double minSafeClearance = 1.5 * t + comp.actualInnerRadiusMm;

    for (const auto& seg : bg.segments2D) {
      for (const auto& ch : pattern.circleHoles) {
        const double distToCenterline = pointToSegmentDist2D(ch.center, seg.start, seg.end) - ch.radiusMm;
        const double distToTangent = distToCenterline - halfBa;
        if (distToCenterline > 0.25 && distToTangent < minSafeClearance && !emittedHoleNearBend) {
          emittedHoleNearBend = true;
          pattern.dfmWarnings.push_back({
              "HOLE_NEAR_BEND_DISTORTION",
              "warning",
              "Có lỗ cắt nằm quá sát đường chấn (< 1.5*t + R_i), lỗ có nguy cơ bị kéo méo bầu dục khi chấn.",
              "Hole located closer than (1.5*t + R_i) to bend tangent line; risk of hole ovalization during bending.",
              {bg.groupId},
          });
        }
      }
      for (const auto& hLoop : pattern.polyHoleLoops) {
        double minVertexDist = std::numeric_limits<double>::infinity();
        for (const auto& hp : hLoop) {
          minVertexDist = std::min(minVertexDist, pointToSegmentDist2D(hp, seg.start, seg.end));
        }
        const double distToTangent = minVertexDist - halfBa;
        if (minVertexDist > 0.25 && distToTangent < minSafeClearance && !emittedHoleNearBend) {
          emittedHoleNearBend = true;
          pattern.dfmWarnings.push_back({
              "HOLE_NEAR_BEND_DISTORTION",
              "warning",
              "Có lỗ khoét nằm sát đường chấn (< 1.5*t + R_i), mép lỗ dễ bị biến dạng kéo giãn khi chấn.",
              "Cutout located closer than (1.5*t + R_i) to bend tangent line; risk of edge distortion.",
              {bg.groupId},
          });
        }
      }
    }
  }
}

} // namespace shsp
