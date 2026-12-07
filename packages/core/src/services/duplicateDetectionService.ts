/**
 * Duplicate Part Detection Service
 * Finds if a part (by filename or 3D canonical geometry hash + chirality) was previously quoted
 */

import { query } from '../database/connection';
import type { PartChirality } from '../types/stepUnfold';

export interface DuplicateMatch {
  quoteNumber: string;
  quoteDate: string;
  unitPrice: number;
  quantity: number;
  clientName: string;
}

export interface DuplicateLookupFileItem {
  id: string;
  name: string;
  sheetMetalMeta?: {
    canonicalGeometryHash?: string;
    chirality?: PartChirality;
  };
}

function extractQuotePartList(data: any): any[] {
  if (Array.isArray(data?.files)) return data.files;
  if (Array.isArray(data?.parts)) return data.parts;
  return [];
}

function extractSavedUnitPrice(partObj: any): number {
  const raw =
    partObj?.unitFabricationCost ??
    partObj?.costs?.unit_cost ??
    partObj?.unitPrice ??
    0;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
}

/**
 * Search previous quotes for a matching filename
 * Looks through quote JSON data (`data.files` or legacy `data.parts`) for parts with same filename
 */
export async function findDuplicateParts(fileName: string): Promise<DuplicateMatch[]> {
  const sql = `
    SELECT q.quote_number, q.created_at, q.data, c.company_name
    FROM quotes q
    LEFT JOIN clients c ON q.client_id = c.id
    WHERE q.deleted = 0 AND q.data IS NOT NULL
      AND q.data LIKE ?
    ORDER BY q.created_at DESC
    LIMIT 5
  `;

  const cleanName = fileName.replace(/['"]/g, '').replace(/\.dxf$/i, '').trim();
  if (!cleanName) return [];

  try {
    const rows = await query<any>(sql, [`%${cleanName}%`]);

    const matches: DuplicateMatch[] = [];
    for (const row of rows) {
      try {
        const data = JSON.parse(row.data);
        const partList = extractQuotePartList(data);
        if (partList.length === 0) continue;
        const matchingPart = partList.find(
          (p: any) => p?.name?.toLowerCase().replace(/\.dxf$/i, '') === cleanName.toLowerCase(),
        );
        if (matchingPart) {
          matches.push({
            quoteNumber: row.quote_number,
            quoteDate: row.created_at,
            unitPrice: extractSavedUnitPrice(matchingPart),
            quantity: matchingPart.quantity || 1,
            clientName: row.company_name || data?.client?.company || data?.client?.name || '',
          });
        }
      } catch {
        /* skip malformed JSON */
      }
    }

    return matches;
  } catch (err) {
    console.error('Duplicate detection query failed:', err);
    return [];
  }
}

/**
 * Batch check for duplicates across multiple file names OR `DxfFile` items.
 * When `DuplicateLookupFileItem` objects are passed, prioritizes 3D STEP
 * `(canonicalGeometryHash, chirality)` before falling back to filename lookup.
 */
export async function findDuplicatePartsBatch(
  items: Array<string | DuplicateLookupFileItem>,
): Promise<Map<string, DuplicateMatch[]>> {
  const result = new Map<string, DuplicateMatch[]>();
  const promises = items.map(async (item) => {
    if (typeof item === 'string') {
      const matches = await findDuplicateParts(item);
      if (matches.length > 0) {
        result.set(item, matches);
      }
      return;
    }

    const geoHash = item.sheetMetalMeta?.canonicalGeometryHash?.trim();
    let matches: DuplicateMatch[] = [];
    if (geoHash) {
      matches = await findDuplicatePartsByGeometryHash(geoHash, item.sheetMetalMeta?.chirality);
    }
    if (matches.length === 0 && item.name) {
      matches = await findDuplicateParts(item.name);
    }
    if (matches.length > 0) {
      result.set(item.id, matches);
      if (!result.has(item.name)) {
        result.set(item.name, matches);
      }
    }
  });
  await Promise.all(promises);
  return result;
}

/**
 * Search previous quotes for parts matching a canonical 3D STEP geometry hash
 * (`SheetMetalPartMeta.canonicalGeometryHash`), respecting Left/Right chirality
 * so mirrored partners do not falsely collide.
 */
export async function findDuplicatePartsByGeometryHash(
  canonicalGeometryHash: string,
  chirality?: PartChirality,
): Promise<DuplicateMatch[]> {
  const cleanHash = canonicalGeometryHash.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanHash) return [];

  const sql = `
    SELECT q.quote_number, q.created_at, q.data, c.company_name
    FROM quotes q
    LEFT JOIN clients c ON q.client_id = c.id
    WHERE q.deleted = 0 AND q.data IS NOT NULL
      AND q.data LIKE ?
    ORDER BY q.created_at DESC
    LIMIT 5
  `;

  try {
    const rows = await query<any>(sql, [`%${cleanHash}%`]);
    const matches: DuplicateMatch[] = [];

    for (const row of rows) {
      try {
        const data = JSON.parse(row.data);
        const partList = extractQuotePartList(data);
        if (partList.length === 0) continue;
        const matchingPart = partList.find((p: any) => {
          const meta = p?.sheetMetalMeta ?? p?.meta;
          if (!meta || meta.canonicalGeometryHash !== cleanHash) return false;
          if (chirality && meta.chirality && meta.chirality !== chirality) {
            return false;
          }
          return true;
        });
        if (matchingPart) {
          matches.push({
            quoteNumber: row.quote_number,
            quoteDate: row.created_at,
            unitPrice: extractSavedUnitPrice(matchingPart),
            quantity: matchingPart.quantity || 1,
            clientName: row.company_name || data?.client?.company || data?.client?.name || '',
          });
        }
      } catch {
        /* skip malformed JSON */
      }
    }

    return matches;
  } catch (err) {
    console.error('Geometry hash duplicate detection query failed:', err);
    return [];
  }
}

/**
 * Batch check duplicates for `DxfFile` items, prioritizing 3D STEP
 * `(canonicalGeometryHash, chirality)` before falling back to filename lookup.
 * Returns a map keyed by `file.id` (and also `file.name` when no conflict).
 */
export async function findDuplicatePartsForFilesBatch(
  files: DuplicateLookupFileItem[],
): Promise<Map<string, DuplicateMatch[]>> {
  return findDuplicatePartsBatch(files);
}
