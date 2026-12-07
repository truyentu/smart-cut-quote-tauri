/**
 * Material Remnants & Odd Stock Repository (Phase 5)
 *
 * Self-initializing SQLite storage for reusable leftover sheet remnants
 * and odd-sized stock, keyed by (material_group, material_grade, material_thickness).
 */

import { query, execute } from './connection';
import type { MaterialRemnant, MaterialRemnantInput } from './types';

let ensureTablePromise: Promise<void> | null = null;

/**
 * Lazily ensure `material_remnants` table exists in SQLite.
 * Safe on both fresh and pre-existing databases without touching numbered migrations.
 */
export async function ensureRemnantsTable(): Promise<void> {
  if (!ensureTablePromise) {
    ensureTablePromise = (async () => {
      await execute(`
        CREATE TABLE IF NOT EXISTS material_remnants (
          id TEXT PRIMARY KEY,
          material_group TEXT NOT NULL,
          material_grade TEXT NOT NULL,
          material_thickness REAL NOT NULL,
          width REAL NOT NULL,
          height REAL NOT NULL,
          quantity INTEGER NOT NULL DEFAULT 1,
          label TEXT,
          is_remnant INTEGER NOT NULL DEFAULT 1,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await execute(`
        CREATE INDEX IF NOT EXISTS idx_material_remnants_lookup
        ON material_remnants(material_group, material_grade, material_thickness)
      `);
    })().catch((err) => {
      ensureTablePromise = null;
      throw err;
    });
  }
  return ensureTablePromise;
}

/**
 * Get all available remnants / odd stock for a specific material combination.
 */
export async function getRemnantsForMaterial(
  materialGroup: string,
  materialGrade: string,
  materialThickness: number
): Promise<MaterialRemnant[]> {
  await ensureRemnantsTable();
  return query<MaterialRemnant>(
    `SELECT * FROM material_remnants
     WHERE material_group = ?
       AND material_grade = ?
       AND ABS(material_thickness - ?) < 0.01
       AND quantity > 0
     ORDER BY is_remnant DESC, created_at DESC`,
    [materialGroup, materialGrade, materialThickness]
  );
}

/**
 * Get all available remnants across all materials.
 */
export async function getAllRemnants(): Promise<MaterialRemnant[]> {
  await ensureRemnantsTable();
  return query<MaterialRemnant>(
    `SELECT * FROM material_remnants
     WHERE quantity > 0
     ORDER BY material_group, material_grade, material_thickness, is_remnant DESC, created_at DESC`
  );
}

/**
 * Save a usable remnant or odd stock sheet.
 * Normalizes dimensions (`width >= height`) and merges quantity if an identical
 * remnant (same material + dimensions within 1mm + remnant flag) already exists.
 */
export async function saveMaterialRemnant(
  input: MaterialRemnantInput
): Promise<MaterialRemnant> {
  await ensureRemnantsTable();

  const normWidth = Math.round(Math.max(input.width, input.height));
  const normHeight = Math.round(Math.min(input.width, input.height));
  const qty = Math.max(1, Math.round(input.quantity ?? 1));
  const isRemnantInt = input.is_remnant === false ? 0 : 1;

  // Merge with identical existing entry if present
  const existing = await query<MaterialRemnant>(
    `SELECT * FROM material_remnants
     WHERE material_group = ?
       AND material_grade = ?
       AND ABS(material_thickness - ?) < 0.01
       AND ABS(width - ?) < 1.0
       AND ABS(height - ?) < 1.0
       AND is_remnant = ?
     LIMIT 1`,
    [
      input.material_group,
      input.material_grade,
      input.material_thickness,
      normWidth,
      normHeight,
      isRemnantInt,
    ]
  );

  if (existing.length > 0) {
    const updatedQty = existing[0].quantity + qty;
    await execute(
      `UPDATE material_remnants SET quantity = ? WHERE id = ?`,
      [updatedQty, existing[0].id]
    );
    return {
      ...existing[0],
      quantity: updatedQty,
    };
  }

  const id =
    input.id ||
    `rem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const label =
    input.label?.trim() ||
    (isRemnantInt === 1
      ? `Remnant ${normWidth}x${normHeight}`
      : `${normWidth}x${normHeight}`);

  await execute(
    `INSERT INTO material_remnants (
      id, material_group, material_grade, material_thickness,
      width, height, quantity, label, is_remnant
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.material_group,
      input.material_grade,
      input.material_thickness,
      normWidth,
      normHeight,
      qty,
      label,
      isRemnantInt,
    ]
  );

  return {
    id,
    material_group: input.material_group,
    material_grade: input.material_grade,
    material_thickness: input.material_thickness,
    width: normWidth,
    height: normHeight,
    quantity: qty,
    label,
    is_remnant: isRemnantInt,
  };
}

/**
 * Update remnant quantity; deletes the row if quantity <= 0.
 */
export async function updateRemnantQuantity(id: string, quantity: number): Promise<void> {
  await ensureRemnantsTable();
  const nextQty = Math.round(quantity);
  if (nextQty <= 0) {
    await execute('DELETE FROM material_remnants WHERE id = ?', [id]);
    return;
  }
  await execute('UPDATE material_remnants SET quantity = ? WHERE id = ?', [nextQty, id]);
}

/**
 * Delete a saved remnant by ID.
 */
export async function deleteMaterialRemnant(id: string): Promise<void> {
  await ensureRemnantsTable();
  await execute('DELETE FROM material_remnants WHERE id = ?', [id]);
}

export default {
  ensureRemnantsTable,
  getRemnantsForMaterial,
  getAllRemnants,
  saveMaterialRemnant,
  updateRemnantQuantity,
  deleteMaterialRemnant,
};
