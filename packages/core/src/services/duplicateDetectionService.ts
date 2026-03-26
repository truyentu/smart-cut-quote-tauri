/**
 * Duplicate Part Detection Service
 * Finds if a part (by filename) was previously quoted
 */

import { query } from '../database/connection';

export interface DuplicateMatch {
  quoteNumber: string;
  quoteDate: string;
  unitPrice: number;
  quantity: number;
  clientName: string;
}

/**
 * Search previous quotes for a matching filename
 * Looks through quote JSON data for parts with same filename
 */
export async function findDuplicateParts(fileName: string): Promise<DuplicateMatch[]> {
  // Search in quote JSON data blobs
  const sql = `
    SELECT q.quote_number, q.created_at, q.data, c.company_name
    FROM quotes q
    LEFT JOIN clients c ON q.client_id = c.id
    WHERE q.deleted = 0 AND q.data IS NOT NULL
      AND q.data LIKE ?
    ORDER BY q.created_at DESC
    LIMIT 5
  `;

  // Search for filename in JSON (simple LIKE match)
  const cleanName = fileName.replace(/['"]/g, '').replace(/\.dxf$/i, '');
  try {
    const rows = await query<any>(sql, [`%${cleanName}%`]);

    const matches: DuplicateMatch[] = [];
    for (const row of rows) {
      try {
        const data = JSON.parse(row.data);
        if (!data.parts) continue;
        const matchingPart = data.parts.find((p: any) =>
          p.name?.toLowerCase().replace(/\.dxf$/i, '') === cleanName.toLowerCase()
        );
        if (matchingPart) {
          matches.push({
            quoteNumber: row.quote_number,
            quoteDate: row.created_at,
            unitPrice: matchingPart.costs?.unit_cost || matchingPart.unitFabricationCost || 0,
            quantity: matchingPart.quantity || 1,
            clientName: row.company_name || '',
          });
        }
      } catch { /* skip malformed JSON */ }
    }

    return matches;
  } catch (err) {
    console.error('Duplicate detection query failed:', err);
    return [];
  }
}

/**
 * Batch check for duplicates across multiple file names
 * Returns a map: fileName → DuplicateMatch[]
 */
export async function findDuplicatePartsBatch(
  fileNames: string[]
): Promise<Map<string, DuplicateMatch[]>> {
  const result = new Map<string, DuplicateMatch[]>();
  // Run in parallel with limit
  const promises = fileNames.map(async (name) => {
    const matches = await findDuplicateParts(name);
    if (matches.length > 0) {
      result.set(name, matches);
    }
  });
  await Promise.all(promises);
  return result;
}
