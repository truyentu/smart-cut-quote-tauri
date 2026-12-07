/**
 * Smart Material Selection Mode helpers (Package A)
 *
 * Reduces repetitive 3-level dropdown clicks (Group -> Grade -> Thickness) for workshops
 * that cut primarily one material family or one grade across many thicknesses.
 */

import type { AppSettings, MaterialSelectionMode, MaterialStock } from '../services/database/types';
import type { DxfFile } from '../types/quote';

export interface MaterialOptionItem {
  id?: string;
  group: string;
  grade: string;
  thickness: number;
}

export interface MaterialSelectionPrefs {
  mode: MaterialSelectionMode;
  defaultGroup?: string;
  defaultGrade?: string;
  defaultMaterialId?: string;
}

export interface SelectedMaterialTuple {
  group?: string;
  grade?: string;
  thickness?: number;
}

export interface ResolvedMaterialSelectionView {
  groups: string[];
  grades: string[];
  thicknesses: number[];
  effectiveGroup: string;
  effectiveGrade: string;
  effectiveThickness: number;
  showGroup: boolean;
  showGrade: boolean;
  /** True when Group and/or Grade were hidden via fixed_default and user can expand them */
  canOverrideFixed: boolean;
  /** Hidden prefix values shown as a compact badge (e.g. "Mild Steel · A36") */
  collapsedPrefix: {
    group?: string;
    grade?: string;
  };
  /** Count of visible dropdowns (1 = Thickness only, 2 = Group/Grade + Thickness, 3 = all) */
  visibleLevels: 1 | 2 | 3;
}

export const DEFAULT_MATERIAL_SELECTION_PREFS: MaterialSelectionPrefs = {
  mode: 'auto_collapse',
  defaultGroup: '',
  defaultGrade: '',
  defaultMaterialId: '',
};

/**
 * Extract normalized material selection preferences from AppSettings.
 */
export function extractMaterialSelectionPrefs(
  settings?: Partial<AppSettings> | null
): MaterialSelectionPrefs {
  const mode =
    settings?.material_selection_mode === 'full' ||
    settings?.material_selection_mode === 'auto_collapse' ||
    settings?.material_selection_mode === 'fixed_default'
      ? settings.material_selection_mode
      : 'auto_collapse';

  return {
    mode,
    defaultGroup: settings?.default_material_group?.trim() || '',
    defaultGrade: settings?.default_material_grade?.trim() || '',
    defaultMaterialId: settings?.default_material_id?.trim() || '',
  };
}

/**
 * Normalize MaterialStock rows into MaterialOptionItem tuples.
 */
export function stockToMaterialOptions(materials: MaterialStock[]): MaterialOptionItem[] {
  return materials.map((m) => ({
    id: m.id,
    group: m.name,
    grade: m.grade,
    thickness: m.thickness,
  }));
}

/**
 * Build sorted Group -> Grade -> Thickness hierarchy map.
 */
export function buildMaterialHierarchy(
  materials: MaterialOptionItem[]
): Map<string, Map<string, number[]>> {
  const map = new Map<string, Map<string, number[]>>();
  for (const mat of materials) {
    if (!mat.group) continue;
    let gradeMap = map.get(mat.group);
    if (!gradeMap) {
      gradeMap = new Map<string, number[]>();
      map.set(mat.group, gradeMap);
    }
    if (!mat.grade) continue;
    let thicknesses = gradeMap.get(mat.grade);
    if (!thicknesses) {
      thicknesses = [];
      gradeMap.set(mat.grade, thicknesses);
    }
    if (!thicknesses.includes(mat.thickness)) {
      thicknesses.push(mat.thickness);
    }
  }
  for (const gradeMap of map.values()) {
    for (const list of gradeMap.values()) {
      list.sort((a, b) => a - b);
    }
  }
  return map;
}

/**
 * Resolve which dropdown levels should be visible and what effective Group/Grade/Thickness
 * should be used under the configured MaterialSelectionMode.
 */
export function resolveMaterialSelectionView(
  materials: MaterialOptionItem[],
  selected: SelectedMaterialTuple | undefined,
  prefs: MaterialSelectionPrefs = DEFAULT_MATERIAL_SELECTION_PREFS,
  overrideExpanded: boolean = false
): ResolvedMaterialSelectionView {
  const hierarchy = buildMaterialHierarchy(materials);
  const groups = Array.from(hierarchy.keys()).sort();

  const mode = prefs.mode || 'auto_collapse';
  const validDefaultGroup =
    prefs.defaultGroup && hierarchy.has(prefs.defaultGroup) ? prefs.defaultGroup : '';

  // Effective Group
  let effectiveGroup = '';
  if (selected?.group && hierarchy.has(selected.group)) {
    effectiveGroup = selected.group;
  } else if (mode === 'fixed_default' && !overrideExpanded && validDefaultGroup) {
    effectiveGroup = validDefaultGroup;
  } else if (groups.length === 1) {
    effectiveGroup = groups[0];
  }

  // Grades for effectiveGroup
  const gradeMap = effectiveGroup ? hierarchy.get(effectiveGroup) : undefined;
  const grades = gradeMap ? Array.from(gradeMap.keys()).sort() : [];

  const validDefaultGrade =
    effectiveGroup &&
    prefs.defaultGrade &&
    gradeMap?.has(prefs.defaultGrade)
      ? prefs.defaultGrade
      : '';

  // Effective Grade
  let effectiveGrade = '';
  if (selected?.grade && gradeMap?.has(selected.grade)) {
    effectiveGrade = selected.grade;
  } else if (mode === 'fixed_default' && !overrideExpanded && validDefaultGrade) {
    effectiveGrade = validDefaultGrade;
  } else if (grades.length === 1) {
    effectiveGrade = grades[0];
  }

  // Thicknesses for (effectiveGroup, effectiveGrade)
  const thicknesses =
    effectiveGroup && effectiveGrade ? gradeMap?.get(effectiveGrade) || [] : [];

  const effectiveThickness =
    selected?.thickness && thicknesses.includes(selected.thickness)
      ? selected.thickness
      : 0;

  // Check whether ANY group in the workshop has more than 1 grade
  let maxGradesAcrossWorkshop = 0;
  for (const gm of hierarchy.values()) {
    if (gm.size > maxGradesAcrossWorkshop) {
      maxGradesAcrossWorkshop = gm.size;
    }
  }

  // Determine visibility
  let showGroup = true;
  let showGrade = true;
  let canOverrideFixed = false;

  if (mode === 'full' || overrideExpanded) {
    showGroup = true;
    showGrade = true;
  } else if (mode === 'fixed_default') {
    const fixedGroupLocked = Boolean(validDefaultGroup && effectiveGroup === validDefaultGroup);
    const fixedGradeLocked = Boolean(
      fixedGroupLocked &&
        ((validDefaultGrade && effectiveGrade === validDefaultGrade) || grades.length === 1)
    );

    if (fixedGroupLocked && fixedGradeLocked) {
      showGroup = false;
      showGrade = false;
      canOverrideFixed = groups.length > 1 || grades.length > 1;
    } else if (fixedGroupLocked) {
      showGroup = false;
      showGrade = grades.length > 1;
      canOverrideFixed = groups.length > 1;
    } else {
      // Safe fallback to auto_collapse if defaultGroup/defaultGrade no longer exist in DB
      showGroup = groups.length > 1;
      showGrade = effectiveGroup ? grades.length > 1 : maxGradesAcrossWorkshop > 1;
    }
  } else {
    // 'auto_collapse'
    showGroup = groups.length > 1;
    showGrade = effectiveGroup ? grades.length > 1 : maxGradesAcrossWorkshop > 1;
  }

  const collapsedPrefix: { group?: string; grade?: string } = {};
  if (!showGroup && effectiveGroup) {
    collapsedPrefix.group = effectiveGroup;
  }
  if (!showGrade && effectiveGrade) {
    collapsedPrefix.grade = effectiveGrade;
  }

  const visibleCount = (showGroup ? 1 : 0) + (showGrade ? 1 : 0) + 1;
  const visibleLevels = (visibleCount === 1 ? 1 : visibleCount === 2 ? 2 : 3) as 1 | 2 | 3;

  return {
    groups,
    grades,
    thicknesses,
    effectiveGroup,
    effectiveGrade,
    effectiveThickness,
    showGroup,
    showGrade,
    canOverrideFixed,
    collapsedPrefix,
    visibleLevels,
  };
}

/**
 * When the user changes Group, automatically resolve Grade (and Thickness if unique? No — keep Thickness explicit
 * unless only 1 thickness exists in that sole grade) so single-grade groups require zero extra clicks.
 */
export function resolveSelectionAfterGroupChange(
  materials: MaterialOptionItem[],
  nextGroup: string
): { group: string; grade: string; thickness: number } | undefined {
  if (!nextGroup) return undefined;
  const hierarchy = buildMaterialHierarchy(materials);
  const gradeMap = hierarchy.get(nextGroup);
  if (!gradeMap) return { group: nextGroup, grade: '', thickness: 0 };
  const grades = Array.from(gradeMap.keys()).sort();
  if (grades.length === 1) {
    const soleGrade = grades[0];
    const thicknesses = gradeMap.get(soleGrade) || [];
    return {
      group: nextGroup,
      grade: soleGrade,
      thickness: thicknesses.length === 1 ? thicknesses[0] : 0,
    };
  }
  return { group: nextGroup, grade: '', thickness: 0 };
}

/**
 * When the user changes Grade, keep Thickness explicit unless there is only 1 thickness for that grade.
 */
export function resolveSelectionAfterGradeChange(
  materials: MaterialOptionItem[],
  group: string,
  nextGrade: string
): { group: string; grade: string; thickness: number } {
  if (!nextGrade) return { group, grade: '', thickness: 0 };
  const hierarchy = buildMaterialHierarchy(materials);
  const thicknesses = hierarchy.get(group)?.get(nextGrade) || [];
  return {
    group,
    grade: nextGrade,
    thickness: thicknesses.length === 1 ? thicknesses[0] : 0,
  };
}

/**
 * Build DxfFile material fields from a MaterialStock record.
 */
export function buildDxfMaterialFieldsFromStock(spec: MaterialStock): Pick<
  DxfFile,
  'materialGroup' | 'materialGrade' | 'materialThickness' | 'material'
> {
  return {
    materialGroup: spec.name,
    materialGrade: spec.grade,
    materialThickness: spec.thickness,
    material: {
      id: spec.id,
      name: spec.name,
      grade: spec.grade,
      thickness: spec.thickness,
      pricePerKg: spec.price_per_kg,
      density: spec.density,
      cuttingSpeed: spec.cutting_speed,
      pierceCost: spec.pierce_cost,
      cutPricePerMeter: spec.cut_price_per_meter || 0,
    },
  };
}

/**
 * Apply configured default material (default_material_id) to newly uploaded DXF files
 * that do not already have a material assigned.
 */
export function applyDefaultMaterialToFiles(
  files: DxfFile[],
  materials: MaterialStock[],
  settings?: Partial<AppSettings> | null
): DxfFile[] {
  const defaultId = settings?.default_material_id?.trim();
  if (!defaultId) return files;

  const spec = materials.find((m) => m.id === defaultId);
  if (!spec) return files;

  const matFields = buildDxfMaterialFieldsFromStock(spec);
  return files.map((file) => {
    if (file.materialGroup && file.materialGrade && file.materialThickness) {
      return file;
    }
    return {
      ...file,
      ...matFields,
    };
  });
}

/**
 * Recommend DataGrid rowHeight in PartLibrary based on how many material select levels are shown.
 */
export function computePartLibraryRowHeight(
  visibleLevels: 1 | 2 | 3,
  hasAnyExpandedRow: boolean = false
): number {
  if (hasAnyExpandedRow || visibleLevels === 3) return 148;
  if (visibleLevels === 2) return 114;
  return 88;
}
