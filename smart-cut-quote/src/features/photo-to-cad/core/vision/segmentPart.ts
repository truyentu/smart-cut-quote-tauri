import type {
  CalibrationResult,
  Point2D,
  RgbaImage,
  TraceParams,
} from '../types';
import {
  extractCoarseRoi,
  type CoarseContourPx,
  type CoarseRoiStats,
} from './coarseRoi';
import {
  refineSubpixelFeatures,
  type RansacLineSegmentPx,
} from './subpixelEdges';

export type DetectedContourPx = CoarseContourPx;

export interface SegmentationStats {
  isTexturedBg: boolean;
  isStronglyPainted: boolean;
  bgLab: [number, number, number];
  partLab: [number, number, number];
  shadowRatio: number;
  outerSolidity: number;
  isLikely3D: boolean;
  workScale: number;
  leftEdgeSnr: number;
  rightEdgeSnr: number;
  estimatedStripWidthPx?: number;
}

export interface SegmentationResult {
  outerContour: DetectedContourPx | null;
  holeContours: DetectedContourPx[];
  warnings: string[];
  stats: SegmentationStats;
  /** Full-resolution RANSAC straight lines extracted directly from Di Zenzo sub-pixel edgels */
  ransacLines?: RansacLineSegmentPx[];
  debugMasks: {
    foreground: Uint8Array;
    holes: Uint8Array;
    width: number;
    height: number;
  };
}

/**
 * Stage 2 + Stage 3 (v2) Unified Segmentation & Full-Resolution Sub-Pixel Edge/Caliper Extractor:
 *   1. `extractCoarseRoi`: Glare-safe ROI (bridges weld highlights, excludes border-touching objects,
 *      separates 3D painted inner side-walls from top face, strips cast shadows, finds Pass A & B hole seeds).
 *   2. `refineSubpixelFeatures`: Runs 100% native full-resolution (`1920x2560`, scale = 1) multi-channel
 *      Di Zenzo `(L*, a*, b*)` 1D calipers + RANSAC + 64-ray radial bore calipers inside ROI bands.
 */
export function segmentPart(
  image: RgbaImage,
  params: TraceParams,
  mmPerPx: number,
  calibration?: CalibrationResult
): SegmentationResult {
  const coarse = extractCoarseRoi(image, params, mmPerPx, calibration);
  const cStats: CoarseRoiStats = coarse.stats;

  if (!coarse.outerContour) {
    return {
      outerContour: null,
      holeContours: [],
      warnings: coarse.warnings,
      stats: {
        isTexturedBg: cStats.isTexturedBg,
        isStronglyPainted: cStats.isStronglyPainted,
        bgLab: cStats.bgLab,
        partLab: cStats.partLab,
        shadowRatio: cStats.shadowRatio,
        outerSolidity: cStats.outerSolidity,
        isLikely3D: cStats.isLikely3D,
        workScale: cStats.workScale,
        leftEdgeSnr: 1,
        rightEdgeSnr: 1,
      },
      ransacLines: [],
      debugMasks: coarse.debugMasks,
    };
  }

  // Run full-resolution (1920x2560, scale = 1) Di Zenzo sub-pixel calipers & 64-ray radial bore calipers
  const refined = refineSubpixelFeatures(
    image,
    coarse.outerContour,
    coarse.holeContours,
    cStats
  );

  let refinedOuter: DetectedContourPx = coarse.outerContour;
  if (refined.refinedOuterPoints.length >= 8) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of refined.refinedOuterPoints) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    refinedOuter = {
      ...coarse.outerContour,
      points: refined.refinedOuterPoints,
      bboxPx: { minX, minY, maxX, maxY },
    };
  }

  return {
    outerContour: refinedOuter,
    holeContours: refined.refinedHoles,
    warnings: coarse.warnings,
    stats: {
      isTexturedBg: cStats.isTexturedBg,
      isStronglyPainted: cStats.isStronglyPainted,
      bgLab: cStats.bgLab,
      partLab: cStats.partLab,
      shadowRatio: cStats.shadowRatio,
      outerSolidity: cStats.outerSolidity,
      isLikely3D: cStats.isLikely3D,
      workScale: cStats.workScale,
      leftEdgeSnr: refined.leftEdgeSnr,
      rightEdgeSnr: refined.rightEdgeSnr,
      estimatedStripWidthPx: refined.estimatedStripWidthPx,
    },
    ransacLines: refined.ransacLines,
    debugMasks: coarse.debugMasks,
  };
}
