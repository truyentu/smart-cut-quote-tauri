import { calibrateImage } from '../calibration/arucoDetector';
import { initCadSolver, isCadSolverReady } from '../cad-solver/planeGcsSolver';
import { writeCadDxf } from '../dxfWriter';
import { fitPrimitives } from '../primitives/fitPrimitives';
import {
  DEFAULT_CALIBRATION_CONFIG,
  DEFAULT_TRACE_PARAMS,
  type CalibrationConfig,
  type DxfExportOptions,
  type RgbaImage,
  type TraceOutput,
  type TraceParams,
} from '../types';
import { segmentPart } from './segmentPart';

export { initCadSolver, isCadSolverReady };

export interface TraceWorkshopOptions {
  dxfOptions?: DxfExportOptions;
  /** Skip DXF text generation if caller only wants quick preview (default false) */
  skipDxf?: boolean;
}

/**
 * Unified Photo-to-2D-CAD Pipeline:
 *   calibrateImage -> segmentPart -> (optional manual width/height rescale) -> fitPrimitives -> writeCadDxf
 */
export function traceWorkshopPhoto(
  image: RgbaImage,
  calibConfig: CalibrationConfig = DEFAULT_CALIBRATION_CONFIG,
  traceParams: TraceParams = DEFAULT_TRACE_PARAMS,
  options: TraceWorkshopOptions = {}
): TraceOutput {
  // 1. Calibration & Perspective Rectification
  const calibration = calibrateImage(image, calibConfig);
  const rectified = calibration.rectifiedImage;
  let effectiveMmPerPx = calibration.mmPerPx;

  // 2. Foreground Segmentation, Shadow Stripping & Dual Hole/Slot Detection
  let segmentation = segmentPart(rectified, traceParams, effectiveMmPerPx, calibration);
  const extraWarnings: string[] = [];

  // 3. Bind manual-reference Width / Height caliper calibration directly to detected outer part span
  if (
    calibConfig.mode === 'manual-reference' &&
    calibConfig.referenceMm &&
    calibConfig.referenceMm > 0 &&
    (calibConfig.referenceAxis === 'width' || calibConfig.referenceAxis === 'height') &&
    segmentation.outerContour
  ) {
    const bb = segmentation.outerContour.bboxPx;
    const spanPx =
      calibConfig.referenceAxis === 'width' ? bb.maxX - bb.minX : bb.maxY - bb.minY;
    if (spanPx > 4) {
      const calibratedMmPerPx = calibConfig.referenceMm / spanPx;
      const ratio = calibratedMmPerPx / Math.max(1e-6, effectiveMmPerPx);
      effectiveMmPerPx = calibratedMmPerPx;
      calibration.mmPerPx = calibratedMmPerPx;
      calibration.ok = true;
      // Re-run segmentation if scale changed significantly so min/max hole mm thresholds reflect true scale
      if (ratio < 0.78 || ratio > 1.28) {
        segmentation = segmentPart(rectified, traceParams, effectiveMmPerPx, calibration);
      }
    } else {
      extraWarnings.push('Unable to bind manual caliper width/height: detected part span is too small.');
    }
  }

  // 4. Mechanical Primitive Fitting (CIRCLE, SLOT, bulged POLYLINE) + Metrology Report
  let { primitives, report } = fitPrimitives(
    segmentation,
    effectiveMmPerPx,
    traceParams,
    calibration,
    extraWarnings
  );

  // 4b. Final exact binding for manual-reference Width / Height caliper calibration:
  //     After fitPrimitives straightens/ortho-snaps the outer contour, re-lock effectiveMmPerPx
  //     to the exact fitted outer span so report.widthMm / heightMm matches referenceMm within < 0.01 mm!
  if (
    calibConfig.mode === 'manual-reference' &&
    calibConfig.referenceMm &&
    calibConfig.referenceMm > 0 &&
    (calibConfig.referenceAxis === 'width' || calibConfig.referenceAxis === 'height') &&
    segmentation.outerContour
  ) {
    const fittedSpan =
      calibConfig.referenceAxis === 'width' ? report.widthMm : report.heightMm;
    if (fittedSpan > 1e-4 && Math.abs(fittedSpan - calibConfig.referenceMm) > 1e-3) {
      const refinedMmPerPx = effectiveMmPerPx * (calibConfig.referenceMm / fittedSpan);
      effectiveMmPerPx = refinedMmPerPx;
      calibration.mmPerPx = refinedMmPerPx;
      const refitted = fitPrimitives(
        segmentation,
        effectiveMmPerPx,
        traceParams,
        calibration,
        extraWarnings
      );
      primitives = refitted.primitives;
      report = refitted.report;
    }
  }

  // 5. Full-Dimensioned Upright Metric DXF Generation (auto-leveled to 0.00 deg datum by default!)
  const dxfText = options.skipDxf
    ? ''
    : writeCadDxf(primitives, report, {
        includeDimensions: true,
        autoLevelDxf: traceParams.autoLevelDxf !== false,
        partName: image.filename,
        ...options.dxfOptions,
      });

  return {
    calibration,
    primitives,
    report,
    dxfText,
    debugMasks: segmentation.debugMasks,
  };
}
