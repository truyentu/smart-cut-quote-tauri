import { describe, it, expect } from 'vitest';
import {
  applyDefaultMaterialToFiles,
  computePartLibraryRowHeight,
  extractMaterialSelectionPrefs,
  resolveMaterialSelectionView,
  resolveSelectionAfterGradeChange,
  resolveSelectionAfterGroupChange,
  type MaterialOptionItem,
} from '../materialSelectionMode';
import type { MaterialStock } from '../../services/database/types';
import type { DxfFile } from '../../types/quote';

const MULTI_WORKSHOP_MATERIALS: MaterialOptionItem[] = [
  { id: 'm1', group: 'Mild Steel', grade: 'A36', thickness: 2 },
  { id: 'm2', group: 'Mild Steel', grade: 'A36', thickness: 3 },
  { id: 'm3', group: 'Mild Steel', grade: 'A36', thickness: 5 },
  { id: 'm4', group: 'Stainless Steel', grade: '304', thickness: 1.5 },
  { id: 'm5', group: 'Stainless Steel', grade: '304', thickness: 2 },
  { id: 'm6', group: 'Stainless Steel', grade: '316', thickness: 2 },
];

const SINGLE_MATERIAL_WORKSHOP: MaterialOptionItem[] = [
  { id: 's1', group: 'Mild Steel', grade: 'SS400', thickness: 2 },
  { id: 's2', group: 'Mild Steel', grade: 'SS400', thickness: 3 },
  { id: 's3', group: 'Mild Steel', grade: 'SS400', thickness: 5 },
  { id: 's4', group: 'Mild Steel', grade: 'SS400', thickness: 8 },
];

const STOCK_RECORDS: MaterialStock[] = [
  {
    id: 's2',
    name: 'Mild Steel',
    grade: 'SS400',
    thickness: 3,
    sheet_width: 1500,
    sheet_max_length: 3000,
    price_per_kg: 22000,
    density: 7850,
    quantity_in_stock: 10,
    min_quantity: 2,
    cutting_speed: 3500,
    pierce_time: 0.4,
    pierce_cost: 1500,
    cut_price_per_meter: 12000,
    is_active: 1,
  },
];

describe('materialSelectionMode (Package A)', () => {
  it('defaults to auto_collapse when settings are absent', () => {
    const prefs = extractMaterialSelectionPrefs(null);
    expect(prefs.mode).toBe('auto_collapse');
    expect(prefs.defaultGroup).toBe('');
    expect(prefs.defaultGrade).toBe('');
    expect(prefs.defaultMaterialId).toBe('');
  });

  it('auto_collapse collapses both Group and Grade for a single-material workshop (1 click Thickness only)', () => {
    const view = resolveMaterialSelectionView(SINGLE_MATERIAL_WORKSHOP, undefined, {
      mode: 'auto_collapse',
    });

    expect(view.showGroup).toBe(false);
    expect(view.showGrade).toBe(false);
    expect(view.visibleLevels).toBe(1);
    expect(view.effectiveGroup).toBe('Mild Steel');
    expect(view.effectiveGrade).toBe('SS400');
    expect(view.thicknesses).toEqual([2, 3, 5, 8]);
    expect(view.collapsedPrefix).toEqual({ group: 'Mild Steel', grade: 'SS400' });
    expect(computePartLibraryRowHeight(view.visibleLevels)).toBe(88);
  });

  it('auto_collapse hides Grade when a selected multi-workshop group has only 1 grade (Mild Steel -> A36)', () => {
    const view = resolveMaterialSelectionView(
      MULTI_WORKSHOP_MATERIALS,
      { group: 'Mild Steel' },
      { mode: 'auto_collapse' }
    );

    expect(view.showGroup).toBe(true);
    expect(view.showGrade).toBe(false);
    expect(view.visibleLevels).toBe(2);
    expect(view.effectiveGroup).toBe('Mild Steel');
    expect(view.effectiveGrade).toBe('A36');
    expect(view.thicknesses).toEqual([2, 3, 5]);
    expect(computePartLibraryRowHeight(view.visibleLevels)).toBe(114);
  });

  it('auto_collapse shows Grade when selected group has multiple grades (Stainless Steel -> 304/316)', () => {
    const view = resolveMaterialSelectionView(
      MULTI_WORKSHOP_MATERIALS,
      { group: 'Stainless Steel' },
      { mode: 'auto_collapse' }
    );

    expect(view.showGroup).toBe(true);
    expect(view.showGrade).toBe(true);
    expect(view.visibleLevels).toBe(3);
    expect(view.grades).toEqual(['304', '316']);
  });

  it('fixed_default pins default Group + Grade and shows only Thickness with override capability', () => {
    const view = resolveMaterialSelectionView(
      MULTI_WORKSHOP_MATERIALS,
      undefined,
      {
        mode: 'fixed_default',
        defaultGroup: 'Stainless Steel',
        defaultGrade: '304',
      }
    );

    expect(view.showGroup).toBe(false);
    expect(view.showGrade).toBe(false);
    expect(view.visibleLevels).toBe(1);
    expect(view.canOverrideFixed).toBe(true);
    expect(view.effectiveGroup).toBe('Stainless Steel');
    expect(view.effectiveGrade).toBe('304');
    expect(view.thicknesses).toEqual([1.5, 2]);
    expect(view.collapsedPrefix).toEqual({ group: 'Stainless Steel', grade: '304' });

    // When user clicks "Đổi loại" (overrideExpanded = true), all 3 dropdowns expand
    const expanded = resolveMaterialSelectionView(
      MULTI_WORKSHOP_MATERIALS,
      { group: 'Stainless Steel', grade: '304', thickness: 2 },
      {
        mode: 'fixed_default',
        defaultGroup: 'Stainless Steel',
        defaultGrade: '304',
      },
      true
    );
    expect(expanded.showGroup).toBe(true);
    expect(expanded.showGrade).toBe(true);
    expect(expanded.visibleLevels).toBe(3);
  });

  it('fixed_default safely falls back to auto_collapse if saved default group was deleted from DB', () => {
    const view = resolveMaterialSelectionView(MULTI_WORKSHOP_MATERIALS, undefined, {
      mode: 'fixed_default',
      defaultGroup: 'Deleted Aluminum',
      defaultGrade: '5052',
    });

    expect(view.showGroup).toBe(true);
    expect(view.showGrade).toBe(true);
    expect(view.effectiveGroup).toBe('');
  });

  it('full mode always shows all 3 dropdowns even for a single-material workshop', () => {
    const view = resolveMaterialSelectionView(SINGLE_MATERIAL_WORKSHOP, undefined, {
      mode: 'full',
    });

    expect(view.showGroup).toBe(true);
    expect(view.showGrade).toBe(true);
    expect(view.visibleLevels).toBe(3);
    expect(computePartLibraryRowHeight(view.visibleLevels)).toBe(148);
  });

  it('resolveSelectionAfterGroupChange auto-picks sole grade and leaves multi-thickness selectable', () => {
    const next = resolveSelectionAfterGroupChange(MULTI_WORKSHOP_MATERIALS, 'Mild Steel');
    expect(next).toEqual({ group: 'Mild Steel', grade: 'A36', thickness: 0 });

    const multiGrade = resolveSelectionAfterGroupChange(MULTI_WORKSHOP_MATERIALS, 'Stainless Steel');
    expect(multiGrade).toEqual({ group: 'Stainless Steel', grade: '', thickness: 0 });
  });

  it('resolveSelectionAfterGradeChange auto-picks sole thickness when grade has only 1 thickness', () => {
    const next = resolveSelectionAfterGradeChange(
      MULTI_WORKSHOP_MATERIALS,
      'Stainless Steel',
      '316'
    );
    expect(next).toEqual({ group: 'Stainless Steel', grade: '316', thickness: 2 });
  });

  it('applyDefaultMaterialToFiles assigns default material only to unassigned uploaded files', () => {
    const files: DxfFile[] = [
      {
        id: 'f1',
        name: 'unassigned.dxf',
        path: 'C:/tmp/unassigned.dxf',
        size: 100,
        quantity: 1,
        operations: [],
        status: 'ok',
      },
      {
        id: 'f2',
        name: 'already-set.dxf',
        path: 'C:/tmp/already-set.dxf',
        size: 100,
        quantity: 2,
        operations: [],
        status: 'ok',
        materialGroup: 'Stainless Steel',
        materialGrade: '304',
        materialThickness: 1.5,
      },
    ];

    const result = applyDefaultMaterialToFiles(files, STOCK_RECORDS, {
      default_material_id: 's2',
    });

    expect(result[0].materialGroup).toBe('Mild Steel');
    expect(result[0].materialGrade).toBe('SS400');
    expect(result[0].materialThickness).toBe(3);
    expect(result[0].material?.id).toBe('s2');

    // Already assigned file stays untouched
    expect(result[1].materialGroup).toBe('Stainless Steel');
    expect(result[1].materialThickness).toBe(1.5);
  });
});
