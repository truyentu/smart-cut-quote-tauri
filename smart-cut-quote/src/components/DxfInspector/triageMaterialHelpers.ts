import type { MaterialStock } from '../../services/database/types';
import type { PartCadAnnotation } from '@smart-cut/core/services/cadTextAnnotationParser';
import { translateMaterialName, type Language } from '../../i18n';
import type { MaterialSelectionPrefs } from '../../utils/materialSelectionMode';

export interface DraftMaterialSelection {
  group?: string;
  grade?: string;
  thickness?: number;
}

export interface CadMaterialWarningInfo {
  kind: 'mismatch' | 'missing';
  detectedSummary?: string;
  message: string;
  quickApplyFallback?: {
    group: string;
    grade: string;
    thickness: number;
    label: string;
  };
}

export function hasCompleteDraftMaterial(sel?: DraftMaterialSelection | null): boolean {
  return Boolean(
    sel?.group &&
      sel.grade &&
      typeof sel.thickness === 'number' &&
      Number.isFinite(sel.thickness) &&
      sel.thickness > 0,
  );
}

function formatThicknessValue(thk: number): string {
  return Number.isInteger(thk) ? String(thk) : String(Math.round(thk * 100) / 100);
}

/**
 * Find the best 1-click workshop stock row matching a detected CAD thickness when
 * exact group/grade auto-matching did not succeed (e.g., CAD says "Nhôm 5052 t=3ly"
 * while the workshop only stocks "Thép thường A36 · 3 mm").
 */
function findQuickThicknessFallbackStock(
  thicknessMm: number | undefined,
  materials: MaterialStock[],
  selectionPrefs?: MaterialSelectionPrefs,
): MaterialStock | undefined {
  if (thicknessMm === undefined || !Number.isFinite(thicknessMm) || thicknessMm <= 0) {
    return undefined;
  }
  const activeStocks = materials.filter((m) => m.is_active !== 0);
  const matchingThickness = activeStocks.filter(
    (m) => Math.abs(Number(m.thickness) - thicknessMm) <= 0.05,
  );
  if (matchingThickness.length === 0) return undefined;

  // 1. Prefer workshop configured default group/grade if present
  if (selectionPrefs?.defaultGroup) {
    const defGroup = selectionPrefs.defaultGroup.trim().toLowerCase();
    const defGrade = (selectionPrefs.defaultGrade || '').trim().toLowerCase();
    const exactDefault = matchingThickness.find(
      (m) =>
        m.name.trim().toLowerCase() === defGroup &&
        (!defGrade || m.grade.trim().toLowerCase() === defGrade),
    );
    if (exactDefault) return exactDefault;
  }

  // 2. If only 1 stock row exists at this thickness, or all active stocks share one (group, grade)
  if (matchingThickness.length === 1) {
    return matchingThickness[0];
  }

  const distinctGroupGrades = new Set(
    activeStocks.map((m) => `${m.name.trim().toLowerCase()}|${m.grade.trim().toLowerCase()}`),
  );
  if (distinctGroupGrades.size === 1) {
    return matchingThickness[0];
  }

  return undefined;
}

/**
 * Produce an actionable, human-readable warning message (and optional 1-click
 * detected-thickness fallback) for any triage draft that does not yet have a
 * complete material + thickness assigned.
 */
export function describeCadMaterialWarning(params: {
  annotation?: PartCadAnnotation;
  selectedMaterial?: DraftMaterialSelection | null;
  materials: MaterialStock[];
  selectionPrefs?: MaterialSelectionPrefs;
  language: Language;
}): CadMaterialWarningInfo | null {
  const { annotation, selectedMaterial, materials, selectionPrefs, language } = params;
  if (hasCompleteDraftMaterial(selectedMaterial)) {
    return null;
  }

  const isVi = language === 'vi';
  const status = annotation?.materialMatch.status;
  const reason = annotation?.materialMatch.reason || '';

  if (status === 'needs_review' && annotation) {
    const groupLabel = annotation.materialGroupHint
      ? translateMaterialName(annotation.materialGroupHint, language)
      : '';
    const matParts = [groupLabel, annotation.materialGradeHint].filter(Boolean);
    const detectedMatName = matParts.join(' ');
    const thkText =
      annotation.thicknessMm !== undefined
        ? `${formatThicknessValue(annotation.thicknessMm)} mm`
        : '';

    const summaryParts: string[] = [];
    if (detectedMatName) summaryParts.push(detectedMatName);
    if (thkText) summaryParts.push(isVi ? `dày ${thkText}` : thkText);
    const detectedSummary = summaryParts.join(' · ') || undefined;

    let message: string;
    if (reason.startsWith('group_')) {
      message = isVi
        ? `CAD ghi: ${detectedSummary} — Kho xưởng hiện chưa có ${detectedMatName} (không tự áp chéo vật liệu khác loại để tránh báo sai giá).`
        : `CAD specifies ${detectedSummary} — Workshop stock does not carry ${detectedMatName} (not auto-swapped to avoid misquoting).`;
    } else if (reason.startsWith('thickness_')) {
      message = isVi
        ? `CAD ghi: ${detectedSummary} — Kho xưởng hiện chưa có độ dày ${thkText}. Vui lòng chọn độ dày phù hợp bên dưới.`
        : `CAD specifies ${detectedSummary} — Thickness ${thkText} is not in workshop stock. Please choose below.`;
    } else if (reason.startsWith('grade_')) {
      const grade = annotation.materialGradeHint || '';
      message = isVi
        ? `CAD ghi: ${detectedSummary} — Kho xưởng hiện chưa có mác ${grade}. Vui lòng chọn mác tương đương bên dưới.`
        : `CAD specifies ${detectedSummary} — Grade ${grade} is not in workshop stock. Please choose below.`;
    } else if (reason === 'missing_thickness') {
      message = isVi
        ? `CAD chỉ ghi vật liệu (${detectedMatName}) nhưng chưa ghi độ dày — vui lòng chọn độ dày bên dưới.`
        : `CAD specifies material (${detectedMatName}) without thickness — please pick thickness below.`;
    } else if (reason === 'missing_material_group') {
      message = isVi
        ? `CAD chỉ ghi độ dày ${thkText} nhưng chưa ghi loại vật liệu — vui lòng chọn vật liệu bên dưới.`
        : `CAD specifies thickness ${thkText} without material — please pick material below.`;
    } else {
      message = isVi
        ? 'Chưa khớp đủ Vật liệu / Độ dày trong kho xưởng — vui lòng chọn thủ công bên dưới.'
        : 'Material / thickness not matched in workshop stock — please select manually below.';
    }

    const fallbackStock = findQuickThicknessFallbackStock(
      annotation.thicknessMm,
      materials,
      selectionPrefs,
    );

    const quickApplyFallback = fallbackStock
      ? {
          group: fallbackStock.name,
          grade: fallbackStock.grade,
          thickness: fallbackStock.thickness,
          label: `${translateMaterialName(fallbackStock.name, language)} ${fallbackStock.grade} · ${formatThicknessValue(fallbackStock.thickness)} mm`,
        }
      : undefined;

    return {
      kind: 'mismatch',
      detectedSummary,
      message,
      quickApplyFallback,
    };
  }

  // Case: CAD note had NO material or thickness at all (`unannotated` or missing)
  return {
    kind: 'missing',
    message: isVi
      ? 'Ghi chú CAD chưa có thông tin vật liệu / độ dày — vui lòng chọn độ dày bên dưới trước khi đưa vào báo giá.'
      : 'No material or thickness found in CAD notes — please select material & thickness below before adding to quote.',
  };
}
