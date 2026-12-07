#include "shsp_stages.hpp"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <vector>

namespace shsp {

namespace {

std::string toLowerTrim(const std::string& raw) {
  size_t b = 0;
  while (b < raw.size() && std::isspace(static_cast<unsigned char>(raw[b]))) ++b;
  size_t e = raw.size();
  while (e > b && std::isspace(static_cast<unsigned char>(raw[e - 1]))) --e;
  std::string out = raw.substr(b, e - b);
  std::transform(out.begin(), out.end(), out.begin(), [](unsigned char c) {
    return static_cast<char>(std::tolower(c));
  });
  return out;
}

std::string canonicalizeMaterialAlias(const std::string& rawGroup) {
  const std::string g = toLowerTrim(rawGroup);
  if (g.find("stainless") != std::string::npos ||
      g.find("inox") != std::string::npos ||
      g.find("sus304") != std::string::npos ||
      g.find("sus316") != std::string::npos ||
      g.find("sus430") != std::string::npos ||
      g.find("khong gi") != std::string::npos ||
      g.find("không gỉ") != std::string::npos) {
    return "stainless steel";
  }
  if (g.find("aluminum") != std::string::npos ||
      g.find("aluminium") != std::string::npos ||
      g.find("nhom") != std::string::npos ||
      g.find("nhôm") != std::string::npos ||
      g.find("a5052") != std::string::npos ||
      g.find("a6061") != std::string::npos) {
    return "aluminum";
  }
  return "mild steel";
}

double getAirBendRadiusRatio(const std::string& materialGroup) {
  const std::string c = canonicalizeMaterialAlias(materialGroup);
  if (c == "stainless steel") return 0.21;
  if (c == "aluminum") return 0.13;
  return 0.16;
}

double computeDin6935KFactor(double innerRadiusMm, double thicknessMm) {
  const double safeT = std::max(thicknessMm, 0.1);
  const double safeR = std::max(innerRadiusMm, 0.05 * safeT);
  const double kDin = 0.65 + 0.5 * std::log10(safeR / safeT);
  const double ansiK = kDin / 2.0;
  return std::clamp(ansiK, 0.1, 0.5);
}

const std::vector<ShopBendDeductionRuleDto>& getDefaultShopBendRules() {
  static const std::vector<ShopBendDeductionRuleDto> kDefaults = {
      {"Mild Steel", 0.8, 6.0, 1.4, std::nullopt},
      {"Mild Steel", 1.0, 8.0, 1.7, std::nullopt},
      {"Mild Steel", 1.2, 10.0, 2.0, std::nullopt},
      {"Mild Steel", 1.5, 12.0, 2.6, std::nullopt},
      {"Mild Steel", 2.0, 16.0, 3.4, std::nullopt},
      {"Mild Steel", 2.5, 20.0, 4.2, std::nullopt},
      {"Mild Steel", 3.0, 24.0, 5.0, std::nullopt},
      {"Mild Steel", 4.0, 32.0, 6.8, std::nullopt},
      {"Mild Steel", 5.0, 40.0, 8.5, std::nullopt},
      {"Mild Steel", 6.0, 50.0, 10.2, std::nullopt},
      {"Stainless Steel", 1.0, 8.0, 1.8, std::nullopt},
      {"Stainless Steel", 1.2, 10.0, 2.2, std::nullopt},
      {"Stainless Steel", 1.5, 12.0, 2.7, std::nullopt},
      {"Stainless Steel", 2.0, 16.0, 3.6, std::nullopt},
      {"Stainless Steel", 3.0, 24.0, 5.4, std::nullopt},
      {"Aluminum", 1.5, 12.0, 2.4, std::nullopt},
      {"Aluminum", 2.0, 16.0, 3.2, std::nullopt},
      {"Aluminum", 3.0, 24.0, 4.8, std::nullopt},
  };
  return kDefaults;
}

} // namespace

ShopBendDeductionRuleDto resolveShopRule(
    const std::string& materialGroup,
    double thicknessMm,
    const std::vector<ShopBendDeductionRuleDto>& customRules) {
  const double safeT = std::max(thicknessMm, 0.1);
  const auto& defaults = getDefaultShopBendRules();
  const auto& effectiveRules = customRules.empty() ? defaults : customRules;
  const std::string targetGroup = toLowerTrim(materialGroup.empty() ? "Mild Steel" : materialGroup);
  const std::string canonicalTarget = canonicalizeMaterialAlias(materialGroup);

  std::vector<ShopBendDeductionRuleDto> pool;
  for (const auto& r : effectiveRules) {
    if (r.thicknessMm > 0.0 && toLowerTrim(r.materialGroup) == targetGroup) {
      pool.push_back(r);
    }
  }
  if (pool.empty()) {
    for (const auto& r : effectiveRules) {
      if (r.thicknessMm > 0.0 && toLowerTrim(r.materialGroup) == canonicalTarget) {
        pool.push_back(r);
      }
    }
  }
  if (pool.empty()) {
    for (const auto& r : defaults) {
      if (toLowerTrim(r.materialGroup) == canonicalTarget) {
        pool.push_back(r);
      }
    }
  }
  if (pool.empty()) {
    for (const auto& r : defaults) {
      if (r.materialGroup == "Mild Steel") {
        pool.push_back(r);
      }
    }
  }

  std::sort(pool.begin(), pool.end(), [](const auto& a, const auto& b) {
    return a.thicknessMm < b.thicknessMm;
  });

  if (pool.empty()) {
    return {
        materialGroup,
        safeT,
        (safeT > 6.0) ? safeT * 10.0 : safeT * 8.0,
        safeT * 1.7,
        safeT * 1.6,
    };
  }

  for (const auto& r : pool) {
    if (std::abs(r.thicknessMm - safeT) < 1e-3) {
      return r;
    }
  }

  if (safeT <= pool.front().thicknessMm) {
    const double scale = safeT / pool.front().thicknessMm;
    return {
        materialGroup,
        safeT,
        std::round(pool.front().vDieWidthMm * scale * 10.0) / 10.0,
        std::round(pool.front().bendDeduction90Mm * scale * 100.0) / 100.0,
        pool.front().hemDeductionMm.has_value()
            ? std::optional<double>(*pool.front().hemDeductionMm * scale)
            : std::nullopt,
    };
  }

  if (safeT >= pool.back().thicknessMm) {
    const double scale = safeT / pool.back().thicknessMm;
    return {
        materialGroup,
        safeT,
        std::round(pool.back().vDieWidthMm * scale * 10.0) / 10.0,
        std::round(pool.back().bendDeduction90Mm * scale * 100.0) / 100.0,
        pool.back().hemDeductionMm.has_value()
            ? std::optional<double>(*pool.back().hemDeductionMm * scale)
            : std::nullopt,
    };
  }

  for (size_t i = 0; i + 1 < pool.size(); ++i) {
    const auto& lo = pool[i];
    const auto& hi = pool[i + 1];
    if (safeT >= lo.thicknessMm && safeT <= hi.thicknessMm) {
      const double denom = hi.thicknessMm - lo.thicknessMm;
      const double ratio = (denom > 1e-9) ? ((safeT - lo.thicknessMm) / denom) : 0.0;
      return {
          materialGroup,
          safeT,
          lo.vDieWidthMm + ratio * (hi.vDieWidthMm - lo.vDieWidthMm),
          lo.bendDeduction90Mm + ratio * (hi.bendDeduction90Mm - lo.bendDeduction90Mm),
          std::nullopt,
      };
    }
  }

  return {
      materialGroup,
      safeT,
      (safeT > 6.0) ? safeT * 10.0 : safeT * 8.0,
      safeT * 1.7,
      safeT * 1.6,
  };
}

AngleScaledComp computeAngleScaledCompensation(
    double angleDeg,
    double thicknessMm,
    double cadInnerRadiusMm,
    const std::string& materialGroup,
    const std::string& mode,
    double defaultKFactor,
    const std::vector<ShopBendDeductionRuleDto>& customRules) {
  const double safeT = std::max(thicknessMm, 0.1);
  const double clampedDeg = std::clamp(std::abs(angleDeg), 0.5, 179.0);
  const double thetaRad = clampedDeg * (M_PI / 180.0);
  const ShopBendDeductionRuleDto rule = resolveShopRule(materialGroup, safeT, customRules);
  const double vDieWidthMm =
      (rule.vDieWidthMm > 0.0) ? rule.vDieWidthMm : ((safeT > 6.0) ? safeT * 10.0 : safeT * 8.0);
  const double airRadius = getAirBendRadiusRatio(materialGroup) * vDieWidthMm;

  double actualInnerRadiusMm = airRadius;
  double neutralRadiusShopMm = 0.0;

  if (mode == "shop_bend_deduction") {
    const double rawRn = (2.0 / M_PI) * (2.0 * (actualInnerRadiusMm + safeT) - rule.bendDeduction90Mm);
    neutralRadiusShopMm = std::max(0.1 * safeT, rawRn);
  } else if (mode == "din_6935") {
    actualInnerRadiusMm = (cadInnerRadiusMm > 1e-3) ? cadInnerRadiusMm : airRadius;
    const double kDin = computeDin6935KFactor(actualInnerRadiusMm, safeT);
    neutralRadiusShopMm = actualInnerRadiusMm + kDin * safeT;
  } else {
    actualInnerRadiusMm = (cadInnerRadiusMm > 1e-3) ? cadInnerRadiusMm : airRadius;
    const double safeK = std::clamp((defaultKFactor > 0.0 ? defaultKFactor : 0.38), 0.1, 0.5);
    neutralRadiusShopMm = actualInnerRadiusMm + safeK * safeT;
  }

  const double bendAllowanceShopMm = thetaRad * neutralRadiusShopMm;
  const double trimSetbackPerSideMm =
      (actualInnerRadiusMm - std::max(0.0, cadInnerRadiusMm)) * std::tan(0.5 * thetaRad);
  const double hemDeductionMm =
      rule.hemDeductionMm.has_value() && *rule.hemDeductionMm > 0.0 ? *rule.hemDeductionMm : (1.6 * safeT);

  return {
      vDieWidthMm,
      actualInnerRadiusMm,
      neutralRadiusShopMm,
      bendAllowanceShopMm,
      trimSetbackPerSideMm,
      hemDeductionMm,
  };
}

double estimateAirBendingTonnage(
    double thicknessMm,
    double activeLengthMm,
    double vDieWidthMm,
    double utsMpa) {
  if (thicknessMm <= 0.0 || activeLengthMm <= 0.0 || vDieWidthMm <= 0.0 || utsMpa <= 0.0) {
    return 0.0;
  }
  const double tons = (1.42 * utsMpa * thicknessMm * thicknessMm * activeLengthMm) / (1000.0 * vDieWidthMm);
  return std::round(tons * 100.0) / 100.0;
}

double estimatePartWeightKg(
    double netAreaMm2,
    double thicknessMm,
    double densityKgPerDm3) {
  if (!std::isfinite(netAreaMm2) || !std::isfinite(thicknessMm) || netAreaMm2 <= 0.0 || thicknessMm <= 0.0) {
    return 0.0;
  }
  const double safeDensity = (std::isfinite(densityKgPerDm3) && densityKgPerDm3 > 0.0) ? densityKgPerDm3 : 7.85;
  const double densityKgPerM3 = (safeDensity > 100.0) ? safeDensity : (safeDensity * 1000.0);
  const double volumeM3 = (netAreaMm2 * thicknessMm) / 1000000000.0;
  return std::round(volumeM3 * densityKgPerM3 * 1000.0) / 1000.0;
}

} // namespace shsp
