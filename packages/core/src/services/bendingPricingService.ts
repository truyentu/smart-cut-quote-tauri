import type { BendLineGroupMeta } from '../types/stepUnfold';
import type { BendingPricingMode, BendingThicknessTier } from '../database/types';
import {
  DEFAULT_BENDING_MATERIAL_MULTIPLIERS,
  DEFAULT_BENDING_THICKNESS_TIERS,
} from './vnWorkshopPresets';

export interface Raw2DBendSegment {
  start: [number, number];
  end: [number, number];
  layer?: string;
}

export interface BendingPricingSettingsSlice {
  bending_enabled_auto?: boolean;
  bending_pricing_mode?: BendingPricingMode;
  bending_base_rate_per_stroke?: number;
  bending_thickness_factor_per_mm?: number;
  bending_thickness_tiers?: BendingThicknessTier[];
  bending_material_multipliers?: Record<string, number>;
  bending_long_span_threshold_mm?: number;
  bending_long_span_multiplier?: number;
  bending_heavy_part_threshold_kg?: number;
  bending_heavy_part_multiplier?: number;
  bending_setup_fee_per_part?: number;
  bending_min_charge_per_part_type?: number;
  bending_min_charge_per_stroke?: number;
}

export function resolveCanonicalBendingMaterialGroup(materialGroup?: string): string {
  const norm = (materialGroup || '').trim().toLowerCase();
  if (!norm) return 'Mild Steel';
  if (
    norm.includes('stainless') ||
    norm.includes('inox') ||
    norm.includes('sus') ||
    norm.includes('thép không gỉ') ||
    norm.includes('thep khong gi')
  ) {
    return 'Stainless Steel';
  }
  if (
    norm.includes('alumin') ||
    norm.includes('nhôm') ||
    norm.includes('nhom') ||
    /\b(5052|6061|1050|3003)\b/.test(norm)
  ) {
    return 'Aluminum';
  }
  if (
    norm.includes('galvaniz') ||
    norm.includes('kẽm') ||
    norm.includes('kem') ||
    norm.includes('sgcc') ||
    norm === 'gi'
  ) {
    return 'Galvanized Steel';
  }
  if (norm.includes('copper') || norm.includes('đồng') || norm.includes('dong') || norm.includes('brass')) {
    return 'Copper';
  }
  return 'Mild Steel';
}

export function resolveBendingMaterialMultiplier(
  materialGroup?: string,
  multipliers?: Record<string, number>
): number {
  if (!materialGroup || !materialGroup.trim()) return 1.0;
  const trimmed = materialGroup.trim();
  if (multipliers && Number.isFinite(multipliers[trimmed]) && multipliers[trimmed] > 0) {
    return multipliers[trimmed];
  }
  const canonical = resolveCanonicalBendingMaterialGroup(trimmed);
  if (multipliers && Number.isFinite(multipliers[canonical]) && multipliers[canonical] > 0) {
    return multipliers[canonical];
  }
  const fallback = DEFAULT_BENDING_MATERIAL_MULTIPLIERS[canonical];
  return Number.isFinite(fallback) && fallback > 0 ? fallback : 1.0;
}

export function resolveBendingThicknessTier(
  thicknessMm: number,
  tiers?: readonly BendingThicknessTier[]
): BendingThicknessTier {
  const source = tiers && tiers.length > 0 ? tiers : DEFAULT_BENDING_THICKNESS_TIERS;
  const sorted = [...source].sort((a, b) => a.maxThicknessMm - b.maxThicknessMm);
  const safeT = Math.max(0, Number.isFinite(thicknessMm) ? thicknessMm : 0);
  for (const tier of sorted) {
    if (safeT <= tier.maxThicknessMm + 1e-6) {
      return tier;
    }
  }
  return sorted[sorted.length - 1];
}

export function estimatePartWeightKg(
  areaMm2: number,
  thicknessMm: number,
  densityKgPerM3OrDm3: number = 7850
): number {
  if (!Number.isFinite(areaMm2) || !Number.isFinite(thicknessMm) || areaMm2 <= 0 || thicknessMm <= 0) {
    return 0;
  }
  const safeDensity = Number.isFinite(densityKgPerM3OrDm3) && densityKgPerM3OrDm3 > 0 ? densityKgPerM3OrDm3 : 7850;
  // MaterialStock.density in DB can be 7850 (kg/m³) or 7.85 (kg/dm³ / g/cm³)
  const densityKgPerM3 = safeDensity > 100 ? safeDensity : safeDensity * 1000;
  const volumeM3 = (areaMm2 * thicknessMm) / 1_000_000_000;
  return Math.round(volumeM3 * densityKgPerM3 * 1000) / 1000;
}

export function estimateAirBendingTonnage(
  thicknessMm: number,
  activeLengthMm: number,
  vDieWidthMm: number,
  utsMpa: number = 420
): number {
  if (thicknessMm <= 0 || activeLengthMm <= 0 || vDieWidthMm <= 0 || utsMpa <= 0) return 0;
  const tons = (1.42 * utsMpa * thicknessMm * thicknessMm * activeLengthMm) / (1000 * vDieWidthMm);
  return Math.round(tons * 100) / 100;
}

function parseBendDirectionFromLayer(layer?: string): BendLineGroupMeta['direction'] {
  const upper = (layer || '').trim().toUpperCase();
  const isHem = upper.includes('BEND_HEM') || /^(HEM|HEM_UP|HEM_DOWN|IV_HEM|IV_HEM_UP|IV_HEM_DOWN)$/.test(upper);
  if (isHem) {
    return upper.includes('DOWN') ? 'HEM_DOWN' : 'HEM_UP';
  }
  if (upper.includes('DOWN')) return 'DOWN';
  return 'UP';
}

function computeMerged1DActiveLength(intervals: Array<{ tMin: number; tMax: number }>): number {
  if (intervals.length === 0) return 0;
  const sorted = [...intervals].sort((a, b) => a.tMin - b.tMin || a.tMax - b.tMax);
  let curStart = sorted[0].tMin;
  let curEnd = sorted[0].tMax;
  let total = 0;

  for (let i = 1; i < sorted.length; i++) {
    const { tMin, tMax } = sorted[i];
    if (tMin <= curEnd + 1e-4) {
      curEnd = Math.max(curEnd, tMax);
    } else {
      total += Math.max(0, curEnd - curStart);
      curStart = tMin;
      curEnd = tMax;
    }
  }
  total += Math.max(0, curEnd - curStart);
  return total;
}

/**
 * Groups collinear 2D bend segments (e.g. split across cutouts) into physical press-brake strokes.
 */
export function groupCollinearBendSegments(
  segments: Raw2DBendSegment[],
  angleToleranceDeg: number = 1.5,
  offsetToleranceMm: number = 1.0,
  maxSpanMm: number = 2500
): BendLineGroupMeta[] {
  const valid = segments.filter((s) => {
    const len = Math.hypot(s.end[0] - s.start[0], s.end[1] - s.start[1]);
    return Number.isFinite(len) && len >= 2.0;
  });
  if (valid.length === 0) return [];

  const angleTolRad = (angleToleranceDeg * Math.PI) / 180;
  type Bucket = {
    dirVec: [number, number];
    normalVec: [number, number];
    signedOffset: number;
    direction: BendLineGroupMeta['direction'];
    items: { seg: Raw2DBendSegment; tMin: number; tMax: number; len: number }[];
  };

  const buckets: Bucket[] = [];

  for (const seg of valid) {
    const dx = seg.end[0] - seg.start[0];
    const dy = seg.end[1] - seg.start[1];
    const len = Math.hypot(dx, dy);
    // Canonicalize unit direction into [0, π) so opposite segment orientations match
    let ux = dx / len;
    let uy = dy / len;
    if (uy < -1e-6 || (Math.abs(uy) <= 1e-6 && ux < 0)) {
      ux = -ux;
      uy = -uy;
    }
    const nx = -uy;
    const ny = ux;
    const offset = seg.start[0] * nx + seg.start[1] * ny;
    const bendDir = parseBendDirectionFromLayer(seg.layer);

    let matched: Bucket | null = null;
    for (const b of buckets) {
      if (b.direction !== bendDir) continue;
      const dot = Math.abs(ux * b.dirVec[0] + uy * b.dirVec[1]);
      const angleDiff = Math.acos(Math.min(1, dot));
      const bOffset = seg.start[0] * b.normalVec[0] + seg.start[1] * b.normalVec[1];
      if (angleDiff <= angleTolRad && Math.abs(bOffset - b.signedOffset) <= offsetToleranceMm) {
        const bp1 = seg.start[0] * b.dirVec[0] + seg.start[1] * b.dirVec[1];
        const bp2 = seg.end[0] * b.dirVec[0] + seg.end[1] * b.dirVec[1];
        const btMin = Math.min(bp1, bp2);
        const btMax = Math.max(bp1, bp2);
        const curMin = Math.min(btMin, ...b.items.map((it) => it.tMin));
        const curMax = Math.max(btMax, ...b.items.map((it) => it.tMax));
        if (curMax - curMin <= maxSpanMm) {
          matched = b;
          b.items.push({ seg, tMin: btMin, tMax: btMax, len });
          break;
        }
      }
    }

    if (!matched) {
      const p1 = seg.start[0] * ux + seg.start[1] * uy;
      const p2 = seg.end[0] * ux + seg.end[1] * uy;
      buckets.push({
        dirVec: [ux, uy],
        normalVec: [nx, ny],
        signedOffset: offset,
        direction: bendDir,
        items: [{ seg, tMin: Math.min(p1, p2), tMax: Math.max(p1, p2), len }],
      });
    }
  }

  return buckets.map((b, idx) => {
    const minT = Math.min(...b.items.map((i) => i.tMin));
    const maxT = Math.max(...b.items.map((i) => i.tMax));
    const activeLengthMm = computeMerged1DActiveLength(b.items);
    const spanLengthMm = Math.max(activeLengthMm, maxT - minT);
    const isHem = b.direction === 'HEM_UP' || b.direction === 'HEM_DOWN';

    return {
      groupId: `B${idx + 1}`,
      direction: b.direction,
      angleDeg: isHem ? 180 : 90,
      cadInnerRadiusMm: 0,
      effectiveInnerRadiusMm: 0,
      activeLengthMm: Math.round(activeLengthMm * 100) / 100,
      spanLengthMm: Math.round(spanLengthMm * 100) / 100,
      strokesCount: isHem ? 2 : 1,
      estimatedTonnage: 0,
      segments2D: b.items.map((i) => ({ start: i.seg.start, end: i.seg.end })),
    };
  });
}

export interface BendingCostResult {
  effectiveStrokes: number;
  unitBendingCost: number;
  totalBendingCost: number;
}

export function calculatePartBendingCost(params: {
  quantity: number;
  thicknessMm: number;
  partWeightKg: number;
  effectiveBendStrokes: number;
  manualBendStrokesOverride?: number;
  bendGroups?: BendLineGroupMeta[];
  maxBendSpanMm?: number;
  materialGroup?: string;
  settings: BendingPricingSettingsSlice;
}): BendingCostResult {
  const enabled = params.settings.bending_enabled_auto !== false;
  const strokes =
    params.manualBendStrokesOverride !== undefined &&
    Number.isFinite(params.manualBendStrokesOverride) &&
    params.manualBendStrokesOverride >= 0
      ? Math.round(params.manualBendStrokesOverride)
      : Math.max(0, Math.round(params.effectiveBendStrokes || 0));

  if (!enabled || strokes <= 0 || !Number.isFinite(params.quantity) || params.quantity <= 0) {
    return { effectiveStrokes: strokes, unitBendingCost: 0, totalBendingCost: 0 };
  }

  const mode: BendingPricingMode = params.settings.bending_pricing_mode ?? 'linear_legacy';
  const baseRate = Math.max(0, params.settings.bending_base_rate_per_stroke ?? 3000);
  const thickAlpha = Math.max(0, params.settings.bending_thickness_factor_per_mm ?? 0.25);
  const longSpanThreshold = Math.max(100, params.settings.bending_long_span_threshold_mm ?? 1200);
  const longSpanMult = Math.max(1, params.settings.bending_long_span_multiplier ?? 1.5);
  const heavyThreshold = Math.max(0, params.settings.bending_heavy_part_threshold_kg ?? 20);
  const heavyMult = Math.max(1, params.settings.bending_heavy_part_multiplier ?? 1.8);
  const setupFee = Math.max(0, params.settings.bending_setup_fee_per_part ?? 0);
  const minCharge = Math.max(0, params.settings.bending_min_charge_per_part_type ?? 0);
  const minPerStroke = Math.max(0, params.settings.bending_min_charge_per_stroke ?? 3000);

  const safeThickness = Math.max(0, params.thicknessMm || 0);
  const kMat = resolveBendingMaterialMultiplier(
    params.materialGroup,
    params.settings.bending_material_multipliers
  );
  const kThick = 1 + Math.max(0, safeThickness - 2.0) * thickAlpha;
  const kHeavy = (params.partWeightKg || 0) > heavyThreshold ? heavyMult : 1.0;

  const resolveSpanMult = (spanMm: number): number => {
    if (spanMm > longSpanThreshold * 2) return Math.round((1 + (longSpanMult - 1) * 2.4) * 1000) / 1000;
    if (spanMm > longSpanThreshold) return longSpanMult;
    return 1.0;
  };

  const tier = resolveBendingThicknessTier(safeThickness, params.settings.bending_thickness_tiers);

  let unitCost = 0;
  const useGroups =
    params.manualBendStrokesOverride === undefined &&
    params.bendGroups &&
    params.bendGroups.length > 0;

  if (mode === 'per_meter_tier') {
    if (useGroups && params.bendGroups) {
      for (const g of params.bendGroups) {
        const lengthM = Math.max(0, (g.activeLengthMm || g.spanLengthMm || 0) / 1000);
        const strokeCost = Math.max(minPerStroke, lengthM * tier.ratePerMeter);
        unitCost += Math.max(0, g.strokesCount) * strokeCost * kMat * kHeavy;
      }
    } else {
      const lengthM = Math.max(0, (params.maxBendSpanMm ?? 0) / 1000);
      const strokeCost = Math.max(minPerStroke, lengthM * tier.ratePerMeter);
      unitCost = strokes * strokeCost * kMat * kHeavy;
    }
  } else if (mode === 'per_stroke_tier') {
    const strokeBaseRate = Math.max(0, tier.ratePerStroke);
    if (useGroups && params.bendGroups) {
      for (const g of params.bendGroups) {
        const kSpan = resolveSpanMult(g.spanLengthMm || 0);
        unitCost += Math.max(0, g.strokesCount) * strokeBaseRate * kMat * kSpan * kHeavy;
      }
    } else {
      const kSpan = resolveSpanMult(params.maxBendSpanMm ?? 0);
      unitCost = strokes * strokeBaseRate * kMat * kSpan * kHeavy;
    }
  } else {
    // 'linear_legacy' (100% backward compatible with Milestone 1 formula)
    if (useGroups && params.bendGroups) {
      for (const g of params.bendGroups) {
        const kSpan = resolveSpanMult(g.spanLengthMm || 0);
        unitCost += Math.max(0, g.strokesCount) * baseRate * kThick * kMat * kSpan * kHeavy;
      }
    } else {
      const kSpan = resolveSpanMult(params.maxBendSpanMm ?? 0);
      unitCost = strokes * baseRate * kThick * kMat * kSpan * kHeavy;
    }
  }

  const rawTotal = Math.max(minCharge, setupFee + unitCost * params.quantity);
  const finalUnit = rawTotal / params.quantity;

  return {
    effectiveStrokes: strokes,
    unitBendingCost: Math.round(finalUnit * 100) / 100,
    totalBendingCost: Math.round(rawTotal * 100) / 100,
  };
}
