/**
 * Industrial Fiber Laser Cutting Technology Parameter Table
 *
 * Provides standard thickness-dependent clearance rules (part-to-part skeleton
 * bridge width, clamp/edge sheet margin, pierce lead-in allowance, co-edge
 * eligibility, and minimum cutout size for part-in-hole nesting) aligned with
 * commercial CypNest / CypCut / ProNest shop-floor guidelines.
 */

export type NestingRotationMode =
  | 'auto'
  | 'fine_15deg'
  | 'continuous'
  | 'orthogonal'
  | 'grain_locked'
  | 'none';

export interface LaserTechParameters {
  /** Minimum part-to-part skeleton bridge width in mm */
  partSpacingMm: number;
  /** Perimeter sheet clamp / raw edge clearance in mm */
  sheetMarginMm: number;
  /** Standard pierce lead-in length allowance in mm */
  leadInLengthMm: number;
  /** Whether common-line (co-edge) cutting is safe at this thickness */
  coEdgeAllowed: boolean;
  /** Minimum interior hole dimension (mm) worth considering for part-in-hole */
  minHoleSizeMm: number;
}

/**
 * Look up recommended fiber laser nesting parameters for a given plate thickness (mm).
 */
export function getLaserTechParamsForThickness(thicknessMm: number): LaserTechParameters {
  if (!Number.isFinite(thicknessMm) || thicknessMm <= 0) {
    return {
      partSpacingMm: 5.0,
      sheetMarginMm: 10.0,
      leadInLengthMm: 3.0,
      coEdgeAllowed: true,
      minHoleSizeMm: 50.0,
    };
  }

  if (thicknessMm <= 1.5) {
    return {
      partSpacingMm: 2.0,
      sheetMarginMm: 8.0,
      leadInLengthMm: 2.0,
      coEdgeAllowed: true,
      minHoleSizeMm: 40.0,
    };
  }

  if (thicknessMm <= 3.0) {
    return {
      partSpacingMm: 3.5,
      sheetMarginMm: 10.0,
      leadInLengthMm: 3.0,
      coEdgeAllowed: true,
      minHoleSizeMm: 50.0,
    };
  }

  if (thicknessMm <= 6.0) {
    return {
      partSpacingMm: 5.0,
      sheetMarginMm: 12.0,
      leadInLengthMm: 4.5,
      coEdgeAllowed: true,
      minHoleSizeMm: 65.0,
    };
  }

  if (thicknessMm <= 10.0) {
    return {
      partSpacingMm: 8.0,
      sheetMarginMm: 15.0,
      leadInLengthMm: 7.0,
      coEdgeAllowed: false,
      minHoleSizeMm: 90.0,
    };
  }

  if (thicknessMm <= 16.0) {
    return {
      partSpacingMm: 12.0,
      sheetMarginMm: 18.0,
      leadInLengthMm: 9.5,
      coEdgeAllowed: false,
      minHoleSizeMm: 120.0,
    };
  }

  return {
    partSpacingMm: 16.0,
    sheetMarginMm: 22.0,
    leadInLengthMm: 12.0,
    coEdgeAllowed: false,
    minHoleSizeMm: 150.0,
  };
}
