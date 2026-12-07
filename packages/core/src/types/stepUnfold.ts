export type PartChirality = 'symmetric' | 'left' | 'right';

export type StepBodyClassification =
  | 'flat_sheet'
  | 'folded_sheet'
  | 'closed_tube_or_profile'
  | 'solid_or_hardware'
  | 'freeform_non_developable';

export type StepDfmWarningCode =
  | 'AUTO_RIPPED_CLOSED_CORNER'
  | 'ZERO_RADIUS_SHARP_BEND_SYNTHESIZED'
  | 'COUNTERSINK_MIN_DIAMETER_APPLIED'
  | 'FORMING_FEATURE_SUPPRESSED'
  | 'FLANGE_SHORTER_THAN_VDIE_MIN'
  | 'JOGGLE_OFFSET_TOOLING_REQUIRED'
  | 'HOLE_NEAR_BEND_DISTORTION'
  | 'POTENTIAL_PRESS_BRAKE_COLLISION'
  | 'MIRROR_PAIR_OPPOSITE_BEND_HANDEDNESS'
  | 'SURFACE_GRAIN_OR_CSINK_NO_MIRROR';

export interface StepDfmWarning {
  code: StepDfmWarningCode;
  severity: 'info' | 'warning' | 'error';
  messageVi: string;
  messageEn: string;
  relatedFeatureIds?: string[];
}

export interface BendLineGroupMeta {
  groupId: string;
  direction: 'UP' | 'DOWN' | 'HEM_UP' | 'HEM_DOWN' | 'STEP_CONE';
  angleDeg: number;
  cadInnerRadiusMm: number;
  effectiveInnerRadiusMm: number;
  activeLengthMm: number;
  spanLengthMm: number;
  strokesCount: number;
  estimatedTonnage: number;
  segments2D: { start: [number, number]; end: [number, number] }[];
}

export type BendCompensationMode = 'shop_bend_deduction' | 'k_factor' | 'din_6935';

export type DxfExportVariant = 'cypcut_annotated' | 'clean_cut_only';

export interface SheetMetalPartMeta {
  sourceFormat: 'step_3d' | 'dxf_2d';
  sourceStepFileName?: string;
  sourceStepSha256?: string;
  stepSolidId?: string;
  canonicalGeometryHash?: string;
  classification: StepBodyClassification;
  detectedThicknessMm: number;
  bbox3DMm?: { x: number; y: number; z: number };
  netAreaMm2: number;
  partWeightKg: number;
  chirality: PartChirality;
  mirrorPartnerFileId?: string;
  autoRippedSeamCount: number;
  autoRippedLengthMm: number;
  countersinkCount: number;
  formingFeatureCount: number;
  bendGroups: BendLineGroupMeta[];
  effectiveBendStrokes: number;
  manualBendStrokesOverride?: number;
  maxBendSpanMm: number;
  maxRequiredTonnage: number;
  lockMirrorInNesting: boolean;
  hasDirectionalGrain?: boolean;
  cleanCutDxfPath?: string;
  isometricThumbDataUrl?: string;
  dfmWarnings: StepDfmWarning[];
}

export interface ShopBendDeductionRule {
  materialGroup: string;
  thicknessMm: number;
  vDieWidthMm: number;
  bendDeduction90Mm: number;
  hemDeductionMm?: number;
}

export interface StepUnfoldRequest {
  requestId: string;
  stepFilePath: string;
  displayFileName: string;
  materialGroup: string;
  densityKgPerDm3: number;
  utsMpa: number;
  hasDirectionalSurface: boolean;
  compensationMode: BendCompensationMode;
  defaultKFactor: number;
  shopRules: ShopBendDeductionRule[];
  dxfExportVariant: 'cypcut_annotated' | 'clean_cut_only';
}

export interface StepExtractedPartItem {
  partId: string;
  partName: string;
  bomQuantity: number;
  classification: StepBodyClassification;
  unfoldSuccess: boolean;
  unfoldErrorMessage?: string;
  bbox3DMm: { x: number; y: number; z: number };
  flatWidthMm?: number;
  flatHeightMm?: number;
  previewMeshGlbPath?: string;
  annotatedDxfPath?: string;
  cleanCutDxfPath?: string;
  meta: SheetMetalPartMeta;
}

export interface StepUnfoldManifest {
  requestId: string;
  sourceFileName: string;
  unitScaleToMm: number;
  totalRawOccurrences: number;
  uniqueParts: StepExtractedPartItem[];
  elapsedMs: number;
}
