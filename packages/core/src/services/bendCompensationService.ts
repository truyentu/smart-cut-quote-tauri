import type { BendCompensationMode, ShopBendDeductionRule } from '../types/stepUnfold';

export const DEFAULT_SHOP_BEND_RULES: ShopBendDeductionRule[] = [
  // Mild Steel (CT3 / SS400) — V ≈ 8t, BD_90 ≈ 1.7t
  { materialGroup: 'Mild Steel', thicknessMm: 0.8, vDieWidthMm: 6, bendDeduction90Mm: 1.4 },
  { materialGroup: 'Mild Steel', thicknessMm: 1.0, vDieWidthMm: 8, bendDeduction90Mm: 1.7 },
  { materialGroup: 'Mild Steel', thicknessMm: 1.2, vDieWidthMm: 10, bendDeduction90Mm: 2.0 },
  { materialGroup: 'Mild Steel', thicknessMm: 1.5, vDieWidthMm: 12, bendDeduction90Mm: 2.6 },
  { materialGroup: 'Mild Steel', thicknessMm: 2.0, vDieWidthMm: 16, bendDeduction90Mm: 3.4 },
  { materialGroup: 'Mild Steel', thicknessMm: 2.5, vDieWidthMm: 20, bendDeduction90Mm: 4.2 },
  { materialGroup: 'Mild Steel', thicknessMm: 3.0, vDieWidthMm: 24, bendDeduction90Mm: 5.0 },
  { materialGroup: 'Mild Steel', thicknessMm: 4.0, vDieWidthMm: 32, bendDeduction90Mm: 6.8 },
  { materialGroup: 'Mild Steel', thicknessMm: 5.0, vDieWidthMm: 40, bendDeduction90Mm: 8.5 },
  { materialGroup: 'Mild Steel', thicknessMm: 6.0, vDieWidthMm: 50, bendDeduction90Mm: 10.2 },
  // Stainless Steel (SUS304) — higher springback & inner radius (~0.21V)
  { materialGroup: 'Stainless Steel', thicknessMm: 1.0, vDieWidthMm: 8, bendDeduction90Mm: 1.8 },
  { materialGroup: 'Stainless Steel', thicknessMm: 1.2, vDieWidthMm: 10, bendDeduction90Mm: 2.2 },
  { materialGroup: 'Stainless Steel', thicknessMm: 1.5, vDieWidthMm: 12, bendDeduction90Mm: 2.7 },
  { materialGroup: 'Stainless Steel', thicknessMm: 2.0, vDieWidthMm: 16, bendDeduction90Mm: 3.6 },
  { materialGroup: 'Stainless Steel', thicknessMm: 3.0, vDieWidthMm: 24, bendDeduction90Mm: 5.4 },
  // Aluminum (A5052)
  { materialGroup: 'Aluminum', thicknessMm: 1.5, vDieWidthMm: 12, bendDeduction90Mm: 2.4 },
  { materialGroup: 'Aluminum', thicknessMm: 2.0, vDieWidthMm: 16, bendDeduction90Mm: 3.2 },
  { materialGroup: 'Aluminum', thicknessMm: 3.0, vDieWidthMm: 24, bendDeduction90Mm: 4.8 },
];

function canonicalizeMaterialGroupAlias(rawGroup: string): string {
  const g = (rawGroup || '').trim().toLowerCase();
  if (
    g.includes('stainless') ||
    g.includes('inox') ||
    g.includes('sus304') ||
    g.includes('sus316') ||
    g.includes('sus430') ||
    g.includes('không gỉ') ||
    g.includes('khong gi')
  ) {
    return 'stainless steel';
  }
  if (
    g.includes('aluminum') ||
    g.includes('aluminium') ||
    g.includes('nhôm') ||
    g.includes('nhom') ||
    g.includes('a5052') ||
    g.includes('a6061')
  ) {
    return 'aluminum';
  }
  return 'mild steel';
}

export function getAirBendRadiusRatio(materialGroup: string): number {
  const canonical = canonicalizeMaterialGroupAlias(materialGroup);
  if (canonical === 'stainless steel') return 0.21;
  if (canonical === 'aluminum') return 0.13;
  return 0.16; // Mild Steel, Galvanized Steel, Copper fallback
}

export function computeDin6935KFactor(innerRadiusMm: number, thicknessMm: number): number {
  const safeT = Math.max(thicknessMm, 0.1);
  const safeR = Math.max(innerRadiusMm, 0.05 * safeT);
  const kDin = 0.65 + 0.5 * Math.log10(safeR / safeT);
  const ansiK = kDin / 2.0;
  return Math.min(0.5, Math.max(0.1, ansiK));
}

export function resolveShopBendRule(
  materialGroup: string,
  thicknessMm: number,
  rules: ShopBendDeductionRule[] = DEFAULT_SHOP_BEND_RULES
): ShopBendDeductionRule {
  const safeT = Math.max(thicknessMm, 0.1);
  const effectiveRules = rules && rules.length > 0 ? rules : DEFAULT_SHOP_BEND_RULES;
  const targetGroup = (materialGroup || 'Mild Steel').trim().toLowerCase();

  const groupRules = effectiveRules
    .filter((r) => r.materialGroup.trim().toLowerCase() === targetGroup && r.thicknessMm > 0)
    .sort((a, b) => a.thicknessMm - b.thicknessMm);

  const canonicalTarget = canonicalizeMaterialGroupAlias(materialGroup);
  const aliasRules =
    groupRules.length > 0
      ? groupRules
      : effectiveRules
          .filter((r) => r.materialGroup.trim().toLowerCase() === canonicalTarget && r.thicknessMm > 0)
          .sort((a, b) => a.thicknessMm - b.thicknessMm);

  const defaultAliasPool = DEFAULT_SHOP_BEND_RULES.filter(
    (r) => r.materialGroup.toLowerCase() === canonicalTarget
  );
  const fallbackPool =
    defaultAliasPool.length > 0
      ? defaultAliasPool
      : DEFAULT_SHOP_BEND_RULES.filter((r) => r.materialGroup === 'Mild Steel');
  const pool = aliasRules.length > 0 ? aliasRules : fallbackPool;

  if (pool.length === 0) {
    return {
      materialGroup,
      thicknessMm: safeT,
      vDieWidthMm: safeT > 6 ? safeT * 10 : safeT * 8,
      bendDeduction90Mm: safeT * 1.7,
    };
  }

  for (const r of pool) {
    if (Math.abs(r.thicknessMm - safeT) < 1e-3) {
      return r;
    }
  }

  if (safeT <= pool[0].thicknessMm) {
    const scale = safeT / pool[0].thicknessMm;
    return {
      materialGroup,
      thicknessMm: safeT,
      vDieWidthMm: Math.round(pool[0].vDieWidthMm * scale * 10) / 10,
      bendDeduction90Mm: Math.round(pool[0].bendDeduction90Mm * scale * 100) / 100,
    };
  }

  const last = pool[pool.length - 1];
  if (safeT >= last.thicknessMm) {
    const scale = safeT / last.thicknessMm;
    return {
      materialGroup,
      thicknessMm: safeT,
      vDieWidthMm: Math.round(last.vDieWidthMm * scale * 10) / 10,
      bendDeduction90Mm: Math.round(last.bendDeduction90Mm * scale * 100) / 100,
    };
  }

  // Linear interpolation between bracketing thicknesses
  for (let i = 0; i < pool.length - 1; i++) {
    const lo = pool[i];
    const hi = pool[i + 1];
    if (safeT >= lo.thicknessMm && safeT <= hi.thicknessMm) {
      const denom = hi.thicknessMm - lo.thicknessMm;
      const ratio = denom > 1e-9 ? (safeT - lo.thicknessMm) / denom : 0;
      return {
        materialGroup,
        thicknessMm: safeT,
        vDieWidthMm: lo.vDieWidthMm + ratio * (hi.vDieWidthMm - lo.vDieWidthMm),
        bendDeduction90Mm:
          lo.bendDeduction90Mm + ratio * (hi.bendDeduction90Mm - lo.bendDeduction90Mm),
      };
    }
  }

  return {
    materialGroup,
    thicknessMm: safeT,
    vDieWidthMm: safeT > 6 ? safeT * 10 : safeT * 8,
    bendDeduction90Mm: safeT * 1.7,
  };
}

export interface AngleScaledCompensationResult {
  vDieWidthMm: number;
  actualInnerRadiusMm: number;
  neutralRadiusShopMm: number;
  bendAllowanceShopMm: number;
  trimSetbackPerSideMm: number;
  effectiveKFactor: number;
}

export function computeAngleScaledBendAllowance(params: {
  angleDeg: number;
  thicknessMm: number;
  cadInnerRadiusMm: number;
  materialGroup: string;
  mode: BendCompensationMode;
  defaultKFactor: number;
  shopRules?: ShopBendDeductionRule[];
}): AngleScaledCompensationResult {
  const safeT = Math.max(params.thicknessMm, 0.1);
  const clampedAngleDeg = Math.min(179.0, Math.max(0.5, Math.abs(params.angleDeg)));
  const thetaRad = (clampedAngleDeg * Math.PI) / 180;
  const rule = resolveShopBendRule(params.materialGroup, safeT, params.shopRules);
  const vDieWidthMm = rule.vDieWidthMm > 0 ? rule.vDieWidthMm : safeT > 6 ? safeT * 10 : safeT * 8;
  const airRadius = getAirBendRadiusRatio(params.materialGroup) * vDieWidthMm;

  let actualInnerRadiusMm = airRadius;
  let neutralRadiusShopMm: number;

  if (params.mode === 'shop_bend_deduction') {
    const rawRn = (2 / Math.PI) * (2 * (actualInnerRadiusMm + safeT) - rule.bendDeduction90Mm);
    neutralRadiusShopMm = Math.max(0.1 * safeT, rawRn);
  } else if (params.mode === 'din_6935') {
    actualInnerRadiusMm = params.cadInnerRadiusMm > 1e-3 ? params.cadInnerRadiusMm : airRadius;
    const kDin = computeDin6935KFactor(actualInnerRadiusMm, safeT);
    neutralRadiusShopMm = actualInnerRadiusMm + kDin * safeT;
  } else {
    actualInnerRadiusMm = params.cadInnerRadiusMm > 1e-3 ? params.cadInnerRadiusMm : airRadius;
    const safeK = Math.min(0.5, Math.max(0.1, params.defaultKFactor || 0.38));
    neutralRadiusShopMm = actualInnerRadiusMm + safeK * safeT;
  }

  const bendAllowanceShopMm = thetaRad * neutralRadiusShopMm;
  const trimSetbackPerSideMm =
    (actualInnerRadiusMm - Math.max(0, params.cadInnerRadiusMm)) * Math.tan(thetaRad / 2);
  const effectiveKFactor = Math.min(
    0.5,
    Math.max(0.05, (neutralRadiusShopMm - actualInnerRadiusMm) / safeT)
  );

  return {
    vDieWidthMm,
    actualInnerRadiusMm,
    neutralRadiusShopMm,
    bendAllowanceShopMm,
    trimSetbackPerSideMm,
    effectiveKFactor,
  };
}
