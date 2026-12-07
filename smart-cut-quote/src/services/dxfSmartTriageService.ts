/**
 * 2D DWG/DXF Smart Auto-Routing & Triage Service
 *
 * Bridges offline CAD parsing (`dxfPartSplitterService`, `cadTextAnnotationParser`,
 * `dxfGeometryDeduplicator`) with the Upload page and `DwgDxfInspectorModal`:
 * - Clean single-part mm files bypass the modal (0 extra clicks) with auto-filled specs.
 * - Multi-part files, files with excluded frames/BOMs, or non-mm $INSUNITS files
 *   route into the Light Engineering Studio `DwgDxfInspectorModal` queue.
 */

import type { DxfFile, Material } from '../types/quote';
import type { AppSettings, MaterialStock } from '../services/database/types';
import {
  calculatePolygonPerimeter,
  type DxfAnalysisResult,
  type SplitPartResult,
} from './dxfPartSplitterService';
import {
  associateAnnotationsToParts,
  type PartCadAnnotation,
} from '@smart-cut/core/services/cadTextAnnotationParser';
import {
  deduplicateSplitParts,
  type DeduplicatedPartGroup,
} from '@smart-cut/core/services/dxfGeometryDeduplicator';
import type { ExcludedNoiseItem } from '@smart-cut/core/lib/dxf-converter/types';
import { getAppPlatform } from '../platform';
import { applyDefaultMaterialToFiles } from '../utils/materialSelectionMode';

export type SmartRoutingReason = 'multi_part' | 'excluded_frames' | 'non_mm_units';

export interface SmartAutoRoutingDecision {
  shouldOpenInspectorModal: boolean;
  reasons: SmartRoutingReason[];
  annotations: PartCadAnnotation[];
  dedupGroups: DeduplicatedPartGroup[];
}

export interface DxfTriageQueueItem {
  id: string;
  dxfPath: string;
  displayName: string;
  analysis: DxfAnalysisResult;
  initialRouting: SmartAutoRoutingDecision;
}

export interface TriagePartDraft {
  itemId: string;
  checked: boolean;
  name: string;
  quantity: number;
  selectedMaterial?: {
    group: string;
    grade: string;
    thickness: number;
  };
  /** Representative part (for normal parts) or excluded item geometry (when restored) */
  representativePartIndex?: number;
  memberPartIndices: number[];
  instanceCount: number;
  allEntityIds: string[];
  part: SplitPartResult;
  annotation?: PartCadAnnotation;
  quantityWarning?: DeduplicatedPartGroup['quantityWarning'];
  isRestoredExcluded?: boolean;
  excludedReason?: ExcludedNoiseItem['reason'];
}

export function materialStockToQuoteMaterial(stock: MaterialStock): Material {
  return {
    id: stock.id,
    name: stock.name,
    grade: stock.grade,
    thickness: stock.thickness,
    pricePerKg: stock.price_per_kg,
    density: stock.density,
    cuttingSpeed: stock.cutting_speed,
    pierceCost: stock.pierce_cost,
    cutPricePerMeter: stock.cut_price_per_meter,
  };
}

export function findMaterialStockBySelection(
  materials: MaterialStock[],
  selection?: { group: string; grade: string; thickness: number },
): MaterialStock | undefined {
  if (!selection || !selection.group || !selection.grade) return undefined;
  return materials.find(
    (m) =>
      m.name === selection.group &&
      m.grade === selection.grade &&
      Math.abs(Number(m.thickness) - Number(selection.thickness)) <= 0.05,
  );
}

/**
 * When a workshop locks itself to a single fixed material and enables strict CAD matching,
 * restrict auto-matching candidates to that fixed material group/grade so notes for
 * materials the workshop does NOT cut (e.g. "Inox 304") surface as `needs_review` ("Chưa khớp VL").
 */
export function filterMaterialsForCadMatching(
  materials: MaterialStock[],
  appSettings?: Partial<AppSettings> | null,
): MaterialStock[] {
  if (
    appSettings?.material_selection_mode === 'fixed_default' &&
    appSettings.strict_fixed_material_cad_match !== false &&
    appSettings.default_material_group
  ) {
    const fixedGroup = appSettings.default_material_group.trim().toLowerCase();
    const fixedGrade = (appSettings.default_material_grade || '').trim().toLowerCase();
    const scoped = materials.filter(
      (m) =>
        m.name.trim().toLowerCase() === fixedGroup &&
        (!fixedGrade || m.grade.trim().toLowerCase() === fixedGrade),
    );
    if (scoped.length > 0) {
      return scoped;
    }
  }
  return materials;
}

/**
 * Evaluate whether a parsed DXF/DWG file should go straight into `/upload`
 * or open the `DwgDxfInspectorModal` for fast visual review.
 */
export function evaluateSmartAutoRouting(
  analysis: DxfAnalysisResult,
  materials: MaterialStock[],
  displayName?: string,
  appSettings?: Partial<AppSettings> | null,
): SmartAutoRoutingDecision {
  const effectiveName = displayName || analysis.originalFileName;
  const cadMatchMaterials = filterMaterialsForCadMatching(materials, appSettings);
  const annotations = associateAnnotationsToParts({
    parts: analysis.parts,
    textEntities: analysis.originalDxfData?.textEntities || [],
    leaderCallouts: analysis.leaderCallouts || [],
    bomTables: analysis.bomTables || [],
    paperSpaceTexts: analysis.paperSpaceTexts || [],
    fileName: effectiveName,
    materials: cadMatchMaterials,
  });

  const dedupGroups = deduplicateSplitParts(analysis.parts, annotations);

  const reasons: SmartRoutingReason[] = [];
  if (analysis.partCount >= 2) {
    reasons.push('multi_part');
  }
  if ((analysis.excludedNoiseItems?.length ?? 0) > 0) {
    reasons.push('excluded_frames');
  }
  if (analysis.unitInfo?.needsConfirmation) {
    reasons.push('non_mm_units');
  }

  return {
    shouldOpenInspectorModal: reasons.length > 0,
    reasons,
    annotations,
    dedupGroups,
  };
}

/**
 * Persist normalized mm/exploded DXF content to the platform file service when
 * the preprocessor exploded INSERT/MINSERT blocks or applied non-mm unit scaling,
 * ensuring all downstream viewers, healers, and nesting exporters receive mm geometry.
 */
export async function persistNormalizedWorkingDxfIfNeeded(
  analysis: DxfAnalysisResult,
  fallbackPath: string,
  displayName?: string,
): Promise<string> {
  if (!analysis.wasTransformed || !analysis.normalizedDxfContent) {
    return fallbackPath;
  }
  try {
    const platform = getAppPlatform();
    if (platform?.files?.ingestTextFile) {
      const base = (displayName || analysis.originalFileName || 'normalized.dxf').replace(
        /\.(dxf|dwg)$/i,
        '',
      );
      const outName = `${base}_normalized.dxf`;
      return await platform.files.ingestTextFile(outName, analysis.normalizedDxfContent);
    }
  } catch {
    // Non-fatal in headless tests or read-only environments: keep original path
  }
  return fallbackPath;
}

function buildCadAnnotationMeta(
  ann?: PartCadAnnotation,
  dedup?: {
    instanceCount?: number;
    memberPartIndices?: number[];
    allEntityIds?: string[];
    quantityWarning?: string;
  },
): DxfFile['cadAnnotationMeta'] | undefined {
  const hasNotes = Boolean(ann && (ann.rawNoteQuotes.length > 0 || ann.materialMatch.status !== 'unannotated'));
  const hasDedup = Boolean(dedup && (dedup.instanceCount ?? 1) > 1);
  if (!hasNotes && !hasDedup) return undefined;

  return {
    materialStatus: ann?.materialMatch.status ?? 'unannotated',
    rawNoteQuotes: ann?.rawNoteQuotes ?? [],
    primaryTier: ann?.primaryTier ?? 'none',
    detectedQuantity: ann?.quantity,
    detectedThicknessMm: ann?.thicknessMm,
    detectedMaterialHint: ann?.materialGroupHint,
    detectedGradeHint: ann?.materialGradeHint,
    deduplicatedInstanceCount: dedup?.instanceCount,
    groupedPartIndices: dedup?.memberPartIndices,
    groupedEntityIds: dedup?.allEntityIds,
    quantityWarning: dedup?.quantityWarning,
  };
}

function makeSuggestedPartName(
  baseFileName: string,
  displayIndex: number,
  totalCount: number,
  partCodeHint?: string,
): string {
  const stem = baseFileName.replace(/\.(dxf|dwg)$/i, '');
  if (totalCount <= 1 && !partCodeHint) {
    return `${stem}.dxf`;
  }
  if (partCodeHint) {
    return `${stem}_${partCodeHint}.dxf`;
  }
  return `${stem}_Part${displayIndex + 1}.dxf`;
}

/**
 * Partition newly analyzed DXF files into:
 * 1. `directFiles` (clean single-part mm files that bypass the modal with auto-filled specs)
 * 2. `inspectorQueueItems` (multi-part, excluded frames/BOM, or non-mm files requiring triage)
 */
export async function partitionSmartTriageResults(params: {
  rawFiles: DxfFile[];
  analysisResults: Map<string, DxfAnalysisResult>;
  displayNameMap?: Map<string, string>;
  materials: MaterialStock[];
  appSettings?: Partial<AppSettings> | null;
}): Promise<{
  directFiles: DxfFile[];
  directAnalysisResults: Map<string, DxfAnalysisResult>;
  inspectorQueueItems: DxfTriageQueueItem[];
}> {
  const { rawFiles, analysisResults, displayNameMap, materials, appSettings } = params;

  const directFiles: DxfFile[] = [];
  const directAnalysisResults = new Map<string, DxfAnalysisResult>();
  const inspectorQueueItems: DxfTriageQueueItem[] = [];
  const routedPaths = new Set<string>();

  for (const [dxfPath, analysis] of analysisResults.entries()) {
    const displayName = displayNameMap?.get(dxfPath) || analysis.originalFileName;
    const routing = evaluateSmartAutoRouting(analysis, materials, displayName, appSettings);

    if (routing.shouldOpenInspectorModal && !analysis.hasOpenContours) {
      routedPaths.add(dxfPath);
      inspectorQueueItems.push({
        id: `triage-${Date.now()}-${inspectorQueueItems.length}`,
        dxfPath,
        displayName,
        analysis: {
          ...analysis,
          originalFileName: displayName,
        },
        initialRouting: routing,
      });
      continue;
    }

    // Clean single-part (or open-contour fallback): push straight to upload list
    const workingPath = await persistNormalizedWorkingDxfIfNeeded(analysis, dxfPath, displayName);
    const matchingFiles = rawFiles.filter(
      (f) => f.path === dxfPath || f.originalFilePath === dxfPath,
    );

    const ann = routing.annotations[0];
    const matchedStock =
      ann?.materialMatch.status === 'auto_matched' ? ann.materialMatch.matchedStock : undefined;

    for (const file of matchingFiles) {
      const updated: DxfFile = {
        ...file,
        name: displayName || file.name,
        sourceDisplayName: displayName || file.name,
        path: workingPath,
        originalFilePath: file.originalFilePath ? workingPath : file.originalFilePath,
        quantity: ann?.quantity && ann.quantity >= 1 ? ann.quantity : file.quantity,
        cadAnnotationMeta: buildCadAnnotationMeta(ann),
      };

      if (matchedStock) {
        updated.material = materialStockToQuoteMaterial(matchedStock);
        updated.materialGroup = matchedStock.name;
        updated.materialGrade = matchedStock.grade;
        updated.materialThickness = matchedStock.thickness;
      }

      directFiles.push(updated);
    }

    directAnalysisResults.set(workingPath, {
      ...analysis,
      originalFilePath: workingPath,
      originalFileName: displayName,
    });
  }

  // Pass through any raw files that weren't in analysisResults (e.g. mocked tests)
  for (const file of rawFiles) {
    const srcPath = file.originalFilePath || file.path;
    if (!analysisResults.has(srcPath) && !routedPaths.has(srcPath)) {
      directFiles.push(file);
    }
  }

  // Apply workshop default material ONLY to directFiles that were NOT auto-matched from CAD notes
  const finalDirectFiles =
    appSettings && directFiles.length > 0
      ? directFiles.map((f) => {
          if (f.material || f.materialGroup) return f;
          const [withDefault] = applyDefaultMaterialToFiles([f], materials, appSettings as AppSettings);
          return withDefault || f;
        })
      : directFiles;

  return {
    directFiles: finalDirectFiles,
    directAnalysisResults,
    inspectorQueueItems,
  };
}

/**
 * Convert an ExcludedNoiseItem (e.g., frame or BOM cell) into a synthetic SplitPartResult
 * so the user can restore it with 1 click inside the Inspector Modal.
 */
export function excludedNoiseItemToSplitPart(
  item: ExcludedNoiseItem,
  syntheticIndex: number,
): SplitPartResult {
  return {
    partIndex: syntheticIndex,
    detectionId: -1000 - syntheticIndex,
    boundingBox: item.boundingBox,
    contourCount: 1 + (item.holePolygons?.length || 0),
    holeCount: item.holePolygons?.length || 0,
    estimatedCutLength:
      item.estimatedCutLength || Math.round(calculatePolygonPerimeter(item.exteriorPolygon) * 100) / 100,
    sourceContourIndices: item.sourceContourIndices || [],
    originalEntityIds: item.originalEntityIds || [],
    exteriorPolygon: item.exteriorPolygon,
    holePolygons: item.holePolygons || [],
    internalLines: [],
  };
}

/**
 * Build initial editable draft rows for `DwgDxfInspectorModal` given the current
 * deduplication toggle (`deduplicateMode`).
 */
export function buildTriagePartDrafts(params: {
  analysis: DxfAnalysisResult;
  displayName: string;
  annotations: PartCadAnnotation[];
  dedupGroups: DeduplicatedPartGroup[];
  deduplicateMode: boolean;
  defaultMaterialSelection?: { group: string; grade: string; thickness: number };
}): TriagePartDraft[] {
  const {
    analysis,
    displayName,
    annotations,
    dedupGroups,
    deduplicateMode,
    defaultMaterialSelection,
  } = params;

  const drafts: TriagePartDraft[] = [];

  if (deduplicateMode) {
    dedupGroups.forEach((grp, idx) => {
      const repPart = analysis.parts[grp.representativePartIndex];
      if (!repPart) return;
      const ann = grp.mergedAnnotation;
      const autoMat =
        ann?.materialMatch.status === 'auto_matched' &&
        ann.materialMatch.matchedGroup &&
        ann.materialMatch.matchedGrade &&
        ann.materialMatch.matchedThickness !== undefined
          ? {
              group: ann.materialMatch.matchedGroup,
              grade: ann.materialMatch.matchedGrade,
              thickness: ann.materialMatch.matchedThickness,
            }
          : defaultMaterialSelection;

      drafts.push({
        itemId: grp.groupId,
        checked: true,
        name: makeSuggestedPartName(displayName, idx, dedupGroups.length, ann?.partCodeHint),
        quantity: Math.max(1, grp.suggestedQuantity),
        selectedMaterial: autoMat,
        representativePartIndex: grp.representativePartIndex,
        memberPartIndices: grp.memberPartIndices,
        instanceCount: grp.instanceCount,
        allEntityIds: grp.allEntityIds,
        part: repPart,
        annotation: ann,
        quantityWarning: grp.quantityWarning,
      });
    });
  } else {
    analysis.parts.forEach((part, idx) => {
      const ann = annotations[idx];
      const autoMat =
        ann?.materialMatch.status === 'auto_matched' &&
        ann.materialMatch.matchedGroup &&
        ann.materialMatch.matchedGrade &&
        ann.materialMatch.matchedThickness !== undefined
          ? {
              group: ann.materialMatch.matchedGroup,
              grade: ann.materialMatch.matchedGrade,
              thickness: ann.materialMatch.matchedThickness,
            }
          : defaultMaterialSelection;

      drafts.push({
        itemId: `raw-part-${idx}`,
        checked: true,
        name: makeSuggestedPartName(displayName, idx, analysis.parts.length, ann?.partCodeHint),
        quantity: Math.max(1, ann?.quantity ?? 1),
        selectedMaterial: autoMat,
        representativePartIndex: idx,
        memberPartIndices: [idx],
        instanceCount: 1,
        allEntityIds: part.originalEntityIds || [],
        part,
        annotation: ann,
      });
    });
  }

  // Append excluded drawing frames / BOM grids unchecked by default
  (analysis.excludedNoiseItems || []).forEach((item, idx) => {
    const syntheticPart = excludedNoiseItemToSplitPart(item, idx);
    drafts.push({
      itemId: `excluded-${item.id}`,
      checked: false,
      name: item.label || `Excluded_${idx + 1}.dxf`,
      quantity: 1,
      selectedMaterial: defaultMaterialSelection,
      memberPartIndices: [],
      instanceCount: 1,
      allEntityIds: item.originalEntityIds || [],
      part: syntheticPart,
      isRestoredExcluded: true,
      excludedReason: item.reason,
    });
  });

  return drafts;
}

/**
 * Materialize checked `TriagePartDraft` rows from `DwgDxfInspectorModal` into
 * `DxfFile[]` ready for `quoteStore.addFiles()` and `quoteStore.addDxfAnalysisResults()`.
 */
export async function buildQuoteFilesFromTriageSelection(params: {
  drafts: TriagePartDraft[];
  analysis: DxfAnalysisResult;
  dxfPath: string;
  displayName: string;
  materials: MaterialStock[];
  baseId?: string;
}): Promise<{
  files: DxfFile[];
  analysisResults: Map<string, DxfAnalysisResult>;
  workingPath: string;
}> {
  const { drafts, analysis, dxfPath, displayName, materials } = params;
  const checkedDrafts = drafts.filter((d) => d.checked);
  const workingPath = await persistNormalizedWorkingDxfIfNeeded(analysis, dxfPath, displayName);
  const parentId = params.baseId || `triage-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const treatAsMultiPart =
    checkedDrafts.length > 1 ||
    analysis.partCount > 1 ||
    (analysis.excludedNoiseItems?.length ?? 0) > 0;

  const files: DxfFile[] = checkedDrafts.map((draft, idx) => {
    const stock = findMaterialStockBySelection(materials, draft.selectedMaterial);
    const part = draft.part;
    const area = Math.round(part.boundingBox.width * part.boundingBox.height * 100) / 100;
    const holeDetails = part.holePolygons.map((h) => ({
      perimeter: Math.round(calculatePolygonPerimeter(h) * 100) / 100,
    }));

    return {
      id: treatAsMultiPart ? `${parentId}_part_${idx}` : parentId,
      name: draft.name.trim() || `${displayName.replace(/\.(dxf|dwg)$/i, '')}_Part${idx + 1}.dxf`,
      sourceDisplayName: displayName,
      path: treatAsMultiPart ? `${workingPath}#part=${idx}` : workingPath,
      size: 0,
      quantity: Math.max(1, Math.round(draft.quantity || 1)),
      operations: [],
      status: 'ok',
      selected: true,
      material: stock ? materialStockToQuoteMaterial(stock) : undefined,
      materialGroup: stock?.name || draft.selectedMaterial?.group,
      materialGrade: stock?.grade || draft.selectedMaterial?.grade,
      materialThickness: stock?.thickness ?? draft.selectedMaterial?.thickness,
      metadata: {
        cutLength: part.estimatedCutLength,
        pierceCount: 1 + part.holeCount,
        area,
        dimensions: {
          width: Math.round(part.boundingBox.width * 100) / 100,
          height: Math.round(part.boundingBox.height * 100) / 100,
        },
        holeDetails,
      },
      sheetMetalMeta: part.sheetMetalMeta,
      originalFilePath: workingPath,
      partIndex: idx,
      detectionId: part.detectionId,
      sourceContourIndices: part.sourceContourIndices,
      originalEntityIds: draft.part.originalEntityIds,
      isFromMultiPart: treatAsMultiPart,
      parentFileId: treatAsMultiPart ? parentId : undefined,
      partPolygon: {
        exterior: part.exteriorPolygon,
        holes: part.holePolygons,
        internalLines: part.internalLines,
        boundingBox: part.boundingBox,
      },
      cadAnnotationMeta: buildCadAnnotationMeta(draft.annotation, {
        instanceCount: draft.instanceCount,
        memberPartIndices: draft.memberPartIndices,
        allEntityIds: draft.allEntityIds,
        quantityWarning: draft.quantityWarning,
      }),
    };
  });

  const analysisResults = new Map<string, DxfAnalysisResult>();
  analysisResults.set(workingPath, {
    ...analysis,
    originalFilePath: workingPath,
    originalFileName: displayName,
  });

  return { files, analysisResults, workingPath };
}
