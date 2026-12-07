/**
 * Edit Cost Service
 *
 * Provides functions for building and recalculating detailed cost breakdowns.
 * Supports per-item markup adjustments with live profit estimation.
 */

import {
  DxfFile,
  CostGroupSummary,
  CostLineItem,
  EditCostState,
  MaterialCostByType,
} from '../types/quote';
import { getAppSettings } from '../database';

/**
 * Build Edit Cost state from current quote data
 *
 * Groups files by material type and creates editable cost line items
 * for each file's fabrication cost and each material group's material cost.
 */
export async function buildEditCostState(
  files: DxfFile[],
  materialCostsByType: MaterialCostByType[]
): Promise<EditCostState> {
  const settings = await getAppSettings();

  // Group files by material
  const groupMap = new Map<string, DxfFile[]>();

  for (const file of files) {
    if (file.selected === false) continue;
    const key = `${file.materialGroup || 'Unknown'}-${file.materialGrade || ''}-${file.materialThickness || 0}mm`;
    if (!groupMap.has(key)) {
      groupMap.set(key, []);
    }
    groupMap.get(key)!.push(file);
  }

  const groups: CostGroupSummary[] = [];
  let totalMaterialCost = 0;
  let totalFabricationCost = 0;

  for (const [groupKey, groupFiles] of groupMap) {
    const items: CostLineItem[] = [];
    let groupFabCost = 0;

    // Find material cost for this group
    const matCost = materialCostsByType.find(
      (m) =>
        m.materialGroup === groupFiles[0].materialGroup &&
        m.thickness === groupFiles[0].materialThickness
    );

    const materialCost = matCost?.totalCost || 0;

    // Add material cost line item first
    items.push({
      id: `mat-${groupKey}`,
      label: `Vật liệu: ${groupFiles[0].materialGroup || 'Unknown'} ${groupFiles[0].materialGrade || ''} ${groupFiles[0].materialThickness || 0}mm${matCost ? ` (${matCost.area}m²)` : ''}`,
      category: 'material',
      baseCost: materialCost,
      adjustedCost: materialCost,
      markup: settings.default_material_markup || 0,
      isEditable: true,
    });

    // Add fabrication cost items for each file (split laser vs bending when bendingCost > 0)
    for (const file of groupFiles) {
      const fabCost = file.totalFabricationCost || 0;
      const strokes =
        file.sheetMetalMeta?.manualBendStrokesOverride !== undefined
          ? file.sheetMetalMeta.manualBendStrokesOverride
          : file.sheetMetalMeta?.effectiveBendStrokes || 0;
      const rawBend = Math.max(0, file.bendingCost || 0);

      if (rawBend > 0) {
        const bendCost =
          fabCost > 0
            ? Math.round(Math.min(fabCost, rawBend) * 100) / 100
            : Math.round(rawBend * 100) / 100;
        const cutCost =
          fabCost > 0 ? Math.max(0, Math.round((fabCost - bendCost) * 100) / 100) : 0;

        items.push({
          id: `fab-${file.id}`,
          label: `${file.name} (x${file.quantity}) - Gia công cắt`,
          category: 'cutting',
          baseCost: cutCost,
          adjustedCost: cutCost,
          markup: 0,
          isEditable: true,
        });
        items.push({
          id: `bend-${file.id}`,
          label: `${file.name} (x${file.quantity}) - Công chấn${strokes > 0 ? ` (${strokes} nhát)` : ''}`,
          category: 'bending',
          baseCost: bendCost,
          adjustedCost: bendCost,
          markup: 0,
          isEditable: true,
        });
        groupFabCost += cutCost + bendCost;
      } else {
        items.push({
          id: `fab-${file.id}`,
          label:
            strokes > 0
              ? `${file.name} (x${file.quantity}) - Gia công + ${strokes} chấn`
              : `${file.name} (x${file.quantity}) - Gia công`,
          category: 'cutting',
          baseCost: fabCost,
          adjustedCost: fabCost,
          markup: 0,
          isEditable: true,
        });
        groupFabCost += fabCost;
      }
    }

    totalMaterialCost += materialCost;
    totalFabricationCost += groupFabCost;

    groups.push({
      groupKey,
      materialGroup: groupFiles[0].materialGroup || 'Unknown',
      grade: groupFiles[0].materialGrade || '',
      thickness: groupFiles[0].materialThickness || 0,
      items,
      subtotal: materialCost + groupFabCost,
      materialCost,
      fabricationCost: groupFabCost,
    });
  }

  const totalCost = totalMaterialCost + totalFabricationCost;
  const overallMarkup = settings.default_price_markup || 0;
  const markupAmount = totalCost * (overallMarkup / 100);
  const sellingPrice = totalCost + markupAmount;
  const estimatedProfit = markupAmount;

  return {
    groups,
    totalCost,
    totalMaterialCost,
    totalFabricationCost,
    estimatedProfit,
    profitMargin: sellingPrice > 0 ? (estimatedProfit / sellingPrice) * 100 : 0,
    overallMarkup,
  };
}

/**
 * Recalculate totals after user edits a cost line item
 *
 * Updates adjustedCost based on baseCost + markup for each item,
 * then recalculates group subtotals and overall profit.
 */
export function recalculateEditCost(state: EditCostState): EditCostState {
  let totalMaterialCost = 0;
  let totalFabricationCost = 0;

  const updatedGroups = state.groups.map((group) => {
    let groupMat = 0;
    let groupFab = 0;

    const updatedItems = group.items.map((item) => {
      const adjusted = item.baseCost * (1 + item.markup / 100);
      const adjustedCost = Math.round(adjusted * 100) / 100;

      if (item.category === 'material') {
        groupMat += adjustedCost;
      } else {
        groupFab += adjustedCost;
      }

      return { ...item, adjustedCost };
    });

    totalMaterialCost += groupMat;
    totalFabricationCost += groupFab;

    return {
      ...group,
      items: updatedItems,
      materialCost: groupMat,
      fabricationCost: groupFab,
      subtotal: groupMat + groupFab,
    };
  });

  const totalCost = totalMaterialCost + totalFabricationCost;
  const markupAmount = totalCost * (state.overallMarkup / 100);
  const sellingPrice = totalCost + markupAmount;
  const estimatedProfit = markupAmount;

  return {
    ...state,
    groups: updatedGroups,
    totalCost,
    totalMaterialCost,
    totalFabricationCost,
    estimatedProfit,
    profitMargin: sellingPrice > 0 ? (estimatedProfit / sellingPrice) * 100 : 0,
  };
}

/**
 * Update a single line item's markup and recalculate
 */
export function updateItemMarkup(
  state: EditCostState,
  itemId: string,
  newMarkup: number
): EditCostState {
  const newState: EditCostState = {
    ...state,
    groups: state.groups.map((group) => ({
      ...group,
      items: group.items.map((item) =>
        item.id === itemId ? { ...item, markup: newMarkup } : item
      ),
    })),
  };

  return recalculateEditCost(newState);
}

/**
 * Update a single line item's base cost (manual override) and recalculate
 */
export function updateItemBaseCost(
  state: EditCostState,
  itemId: string,
  newBaseCost: number
): EditCostState {
  const newState: EditCostState = {
    ...state,
    groups: state.groups.map((group) => ({
      ...group,
      items: group.items.map((item) =>
        item.id === itemId ? { ...item, baseCost: newBaseCost } : item
      ),
    })),
  };

  return recalculateEditCost(newState);
}

/**
 * Update overall markup and recalculate profit
 */
export function updateOverallMarkup(
  state: EditCostState,
  newMarkup: number
): EditCostState {
  return recalculateEditCost({ ...state, overallMarkup: newMarkup });
}
