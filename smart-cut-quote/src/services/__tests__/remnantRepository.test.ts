import { describe, it, expect, beforeEach, vi } from 'vitest';
import { initDatabase } from '@smart-cut/core/database/connection';
import {
  saveMaterialRemnant,
  getRemnantsForMaterial,
  updateRemnantQuantity,
} from '@smart-cut/core/database/remnantRepository';

describe('remnantRepository (Phase 5B SQLite Remnant Loop)', () => {
  const mockQuery = vi.fn();
  const mockExecute = vi.fn();

  beforeEach(() => {
    mockQuery.mockReset();
    mockQuery.mockResolvedValue([]);
    mockExecute.mockReset();
    mockExecute.mockResolvedValue({ lastInsertId: 1, rowsAffected: 1 });

    initDatabase({
      query: mockQuery,
      execute: mockExecute,
    } as any);
  });

  it('auto-normalizes dimensions (width >= height) when saving a new remnant', async () => {
    const saved = await saveMaterialRemnant({
      material_group: 'Mild Steel',
      material_grade: 'SS400',
      material_thickness: 3,
      width: 920,
      height: 1220,
      quantity: 1,
      is_remnant: true,
    });

    expect(saved.width).toBe(1220);
    expect(saved.height).toBe(920);
    expect(saved.quantity).toBe(1);
    expect(saved.is_remnant).toBe(1);
    expect(saved.label).toBe('Remnant 1220x920');

    const insertCall = mockExecute.mock.calls.find((call: any[]) =>
      String(call[0]).includes('INSERT INTO material_remnants')
    );
    expect(insertCall).toBeDefined();
    expect(insertCall?.[1]).toEqual(
      expect.arrayContaining(['Mild Steel', 'SS400', 3, 1220, 920, 1])
    );
  });

  it('merges quantity when saving an identical remnant dimension for the same material', async () => {
    mockQuery.mockResolvedValueOnce([
      {
        id: 'rem_existing_1',
        material_group: 'Mild Steel',
        material_grade: 'SS400',
        material_thickness: 3,
        width: 1220,
        height: 920,
        quantity: 2,
        label: 'Remnant 1220x920',
        is_remnant: 1,
      },
    ]);

    const merged = await saveMaterialRemnant({
      material_group: 'Mild Steel',
      material_grade: 'SS400',
      material_thickness: 3,
      width: 920,
      height: 1220,
      quantity: 1,
      is_remnant: true,
    });

    expect(merged.id).toBe('rem_existing_1');
    expect(merged.quantity).toBe(3);

    const updateCall = mockExecute.mock.calls.find((call: any[]) =>
      String(call[0]).includes('UPDATE material_remnants SET quantity = ?')
    );
    expect(updateCall).toBeDefined();
    expect(updateCall?.[1]).toEqual([3, 'rem_existing_1']);
  });

  it('deletes remnant row when updated quantity drops to 0 or below', async () => {
    await updateRemnantQuantity('rem_done', 0);

    const delCall = mockExecute.mock.calls.find((call: any[]) =>
      String(call[0]).includes('DELETE FROM material_remnants')
    );
    expect(delCall).toBeDefined();
    expect(delCall?.[1]).toEqual(['rem_done']);
  });

  it('queries remnants filtered by material group, grade, and thickness', async () => {
    mockQuery.mockResolvedValueOnce([]);

    const rows = await getRemnantsForMaterial('Stainless Steel', '304', 2);
    expect(rows).toEqual([]);
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('FROM material_remnants'),
      ['Stainless Steel', '304', 2]
    );
  });
});
