import { describe, it, expect, vi, beforeEach } from 'vitest';

// The service is re-exported from shared core; mock its database dependency.
vi.mock('@smart-cut/core/database/connection', () => ({
  query: vi.fn(),
}));

import { query } from '@smart-cut/core/database/connection';
import {
  findDuplicateParts,
  findDuplicatePartsBatch,
  type DuplicateMatch,
} from '../duplicateDetectionService';

const mockQuery = query as ReturnType<typeof vi.fn>;

// ─── Helpers ────────────────────────────────────────────────────────
function makeRow(
  overrides: {
    quote_number?: string;
    created_at?: string;
    company_name?: string;
    parts?: any[];
    rawData?: string; // use raw string instead of building JSON
  } = {},
) {
  const {
    quote_number = 'Q-001',
    created_at = '2026-01-15',
    company_name = 'Acme Corp',
    parts = [],
    rawData,
  } = overrides;

  return {
    quote_number,
    created_at,
    company_name,
    data:
      rawData !== undefined
        ? rawData
        : JSON.stringify({ parts }),
  };
}

function makePart(
  name: string,
  opts: { unit_cost?: number; unitFabricationCost?: number; quantity?: number } = {},
) {
  const part: any = { name, quantity: opts.quantity ?? 1 };
  if (opts.unit_cost !== undefined) {
    part.costs = { unit_cost: opts.unit_cost };
  }
  if (opts.unitFabricationCost !== undefined) {
    part.unitFabricationCost = opts.unitFabricationCost;
  }
  return part;
}

// =====================================================================
// findDuplicateParts
// =====================================================================
describe('findDuplicateParts', () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  // ─── No matches ──────────────────────────────────────────────────
  describe('no matches found', () => {
    it('returns empty array when query returns no rows', async () => {
      mockQuery.mockResolvedValue([]);

      const result = await findDuplicateParts('BracketA.dxf');
      expect(result).toEqual([]);
    });

    it('returns empty array when rows exist but no parts match the filename', async () => {
      mockQuery.mockResolvedValue([
        makeRow({ parts: [makePart('OtherPart')] }),
      ]);

      const result = await findDuplicateParts('BracketA.dxf');
      expect(result).toEqual([]);
    });

    it('returns empty array when data.parts is missing', async () => {
      mockQuery.mockResolvedValue([
        { quote_number: 'Q-001', created_at: '2026-01-01', company_name: 'X', data: '{}' },
      ]);

      const result = await findDuplicateParts('BracketA.dxf');
      expect(result).toEqual([]);
    });
  });

  // ─── Single match ────────────────────────────────────────────────
  describe('single match with valid JSON', () => {
    it('returns match with costs.unit_cost', async () => {
      mockQuery.mockResolvedValue([
        makeRow({
          quote_number: 'Q-100',
          created_at: '2026-02-10',
          company_name: 'Steel Inc',
          parts: [makePart('BracketA', { unit_cost: 42.5, quantity: 10 })],
        }),
      ]);

      const result = await findDuplicateParts('BracketA.dxf');

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual<DuplicateMatch>({
        quoteNumber: 'Q-100',
        quoteDate: '2026-02-10',
        unitPrice: 42.5,
        quantity: 10,
        clientName: 'Steel Inc',
      });
    });

    it('returns match with unitFabricationCost fallback', async () => {
      mockQuery.mockResolvedValue([
        makeRow({
          parts: [makePart('Flange', { unitFabricationCost: 18.0, quantity: 5 })],
        }),
      ]);

      const result = await findDuplicateParts('Flange.dxf');

      expect(result).toHaveLength(1);
      expect(result[0].unitPrice).toBe(18.0);
    });

    it('defaults unitPrice to 0 when no cost info', async () => {
      mockQuery.mockResolvedValue([
        makeRow({ parts: [makePart('NoCost')] }),
      ]);

      const result = await findDuplicateParts('NoCost.dxf');

      expect(result).toHaveLength(1);
      expect(result[0].unitPrice).toBe(0);
    });

    it('defaults quantity to 1 when not specified', async () => {
      const part = { name: 'Plate' }; // no quantity field at all
      mockQuery.mockResolvedValue([
        makeRow({ parts: [part] }),
      ]);

      const result = await findDuplicateParts('Plate.dxf');

      expect(result).toHaveLength(1);
      expect(result[0].quantity).toBe(1);
    });

    it('defaults clientName to empty string when company_name is null', async () => {
      // Simulate a DB row where LEFT JOIN yields NULL for company_name
      const row = makeRow({ parts: [makePart('Widget')] });
      row.company_name = null as any;
      mockQuery.mockResolvedValue([row]);

      const result = await findDuplicateParts('Widget.dxf');

      expect(result).toHaveLength(1);
      expect(result[0].clientName).toBe('');
    });
  });

  // ─── Multiple matches ────────────────────────────────────────────
  describe('multiple matches from different quotes', () => {
    it('returns matches from all rows that contain the part', async () => {
      mockQuery.mockResolvedValue([
        makeRow({
          quote_number: 'Q-200',
          created_at: '2026-03-01',
          company_name: 'Client A',
          parts: [makePart('Tube', { unit_cost: 10, quantity: 2 })],
        }),
        makeRow({
          quote_number: 'Q-300',
          created_at: '2026-03-05',
          company_name: 'Client B',
          parts: [makePart('Tube', { unit_cost: 12, quantity: 8 })],
        }),
      ]);

      const result = await findDuplicateParts('Tube.dxf');

      expect(result).toHaveLength(2);
      expect(result[0].quoteNumber).toBe('Q-200');
      expect(result[1].quoteNumber).toBe('Q-300');
    });

    it('skips rows whose parts do not match', async () => {
      mockQuery.mockResolvedValue([
        makeRow({
          quote_number: 'Q-A',
          parts: [makePart('PartX', { unit_cost: 5 })],
        }),
        makeRow({
          quote_number: 'Q-B',
          parts: [makePart('PartY', { unit_cost: 7 })],
        }),
      ]);

      const result = await findDuplicateParts('PartX.dxf');

      expect(result).toHaveLength(1);
      expect(result[0].quoteNumber).toBe('Q-A');
    });
  });

  // ─── Malformed JSON ──────────────────────────────────────────────
  describe('malformed JSON in data column', () => {
    it('skips rows with invalid JSON and processes valid ones', async () => {
      mockQuery.mockResolvedValue([
        makeRow({ rawData: '{this is not valid json}}}' }),
        makeRow({
          quote_number: 'Q-GOOD',
          parts: [makePart('Bracket', { unit_cost: 25 })],
        }),
      ]);

      const result = await findDuplicateParts('Bracket.dxf');

      expect(result).toHaveLength(1);
      expect(result[0].quoteNumber).toBe('Q-GOOD');
    });

    it('returns empty array when all rows have malformed JSON', async () => {
      mockQuery.mockResolvedValue([
        makeRow({ rawData: 'not-json-at-all' }),
        makeRow({ rawData: '' }),
      ]);

      const result = await findDuplicateParts('Whatever.dxf');
      expect(result).toEqual([]);
    });
  });

  // ─── Filename cleaning ───────────────────────────────────────────
  describe('filename cleaning', () => {
    it('strips .dxf extension before matching', async () => {
      mockQuery.mockResolvedValue([
        makeRow({ parts: [makePart('Cover')] }),
      ]);

      const result = await findDuplicateParts('Cover.dxf');

      expect(result).toHaveLength(1);
      // Verify the query was called with cleaned name (no .dxf)
      expect(mockQuery).toHaveBeenCalledWith(
        expect.any(String),
        [expect.stringContaining('Cover')],
      );
      // Should NOT contain .dxf in the LIKE parameter
      const likeParam = mockQuery.mock.calls[0][1][0] as string;
      expect(likeParam).not.toContain('.dxf');
    });

    it('strips .DXF extension (case insensitive)', async () => {
      mockQuery.mockResolvedValue([
        makeRow({ parts: [makePart('Angle')] }),
      ]);

      await findDuplicateParts('Angle.DXF');

      const likeParam = mockQuery.mock.calls[0][1][0] as string;
      expect(likeParam).not.toMatch(/\.dxf/i);
      expect(likeParam).toContain('Angle');
    });

    it('removes single quotes from filename', async () => {
      mockQuery.mockResolvedValue([
        makeRow({ parts: [makePart('Bracket')] }),
      ]);

      await findDuplicateParts("'Bracket'.dxf");

      const likeParam = mockQuery.mock.calls[0][1][0] as string;
      expect(likeParam).not.toContain("'");
      expect(likeParam).toContain('Bracket');
    });

    it('removes double quotes from filename', async () => {
      mockQuery.mockResolvedValue([
        makeRow({ parts: [makePart('Panel')] }),
      ]);

      await findDuplicateParts('"Panel".dxf');

      const likeParam = mockQuery.mock.calls[0][1][0] as string;
      expect(likeParam).not.toContain('"');
      expect(likeParam).toContain('Panel');
    });

    it('handles filename without .dxf extension', async () => {
      mockQuery.mockResolvedValue([
        makeRow({ parts: [makePart('RawName')] }),
      ]);

      const result = await findDuplicateParts('RawName');

      expect(result).toHaveLength(1);
      const likeParam = mockQuery.mock.calls[0][1][0] as string;
      expect(likeParam).toContain('RawName');
    });
  });

  // ─── Case-insensitive matching ───────────────────────────────────
  describe('case-insensitive matching', () => {
    it('matches part name regardless of case', async () => {
      mockQuery.mockResolvedValue([
        makeRow({ parts: [makePart('bracketA')] }),
      ]);

      // Input has different casing
      const result = await findDuplicateParts('BracketA.dxf');
      expect(result).toHaveLength(1);
    });

    it('matches when part has uppercase and input is lowercase', async () => {
      mockQuery.mockResolvedValue([
        makeRow({ parts: [makePart('FLANGE_TOP')] }),
      ]);

      const result = await findDuplicateParts('flange_top.dxf');
      expect(result).toHaveLength(1);
    });

    it('matches when part has .dxf extension in its name', async () => {
      mockQuery.mockResolvedValue([
        makeRow({ parts: [makePart('Cover.dxf')] }),
      ]);

      // Service strips .dxf from both input filename AND part name
      const result = await findDuplicateParts('Cover.dxf');
      expect(result).toHaveLength(1);
    });
  });

  // ─── Query error handling ────────────────────────────────────────
  describe('query error handling', () => {
    it('returns empty array when query throws', async () => {
      mockQuery.mockRejectedValue(new Error('DB connection lost'));

      const result = await findDuplicateParts('SomePart.dxf');
      expect(result).toEqual([]);
    });

    it('does not throw when query rejects', async () => {
      mockQuery.mockRejectedValue(new Error('timeout'));

      await expect(findDuplicateParts('Test.dxf')).resolves.toEqual([]);
    });

    it('logs error to console on query failure', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      mockQuery.mockRejectedValue(new Error('SQLITE_BUSY'));

      await findDuplicateParts('Part.dxf');

      expect(consoleSpy).toHaveBeenCalledWith(
        'Duplicate detection query failed:',
        expect.any(Error),
      );
      consoleSpy.mockRestore();
    });
  });

  // ─── SQL parameter verification ──────────────────────────────────
  describe('SQL query construction', () => {
    it('passes cleaned name wrapped in LIKE wildcards', async () => {
      mockQuery.mockResolvedValue([]);

      await findDuplicateParts('MyPart.dxf');

      expect(mockQuery).toHaveBeenCalledWith(
        expect.any(String),
        ['%MyPart%'],
      );
    });
  });
});

// =====================================================================
// findDuplicatePartsBatch
// =====================================================================
describe('findDuplicatePartsBatch', () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it('returns empty map when no files have matches', async () => {
    mockQuery.mockResolvedValue([]);

    const result = await findDuplicatePartsBatch(['A.dxf', 'B.dxf']);

    expect(result.size).toBe(0);
  });

  it('returns map with only files that have matches', async () => {
    // First call (A.dxf) → has match, second call (B.dxf) → no match
    mockQuery
      .mockResolvedValueOnce([
        makeRow({
          quote_number: 'Q-10',
          created_at: '2026-01-01',
          company_name: 'Foo',
          parts: [makePart('A', { unit_cost: 5 })],
        }),
      ])
      .mockResolvedValueOnce([]);

    const result = await findDuplicatePartsBatch(['A.dxf', 'B.dxf']);

    expect(result.size).toBe(1);
    expect(result.has('A.dxf')).toBe(true);
    expect(result.has('B.dxf')).toBe(false);
    expect(result.get('A.dxf')).toHaveLength(1);
  });

  it('processes all files in parallel', async () => {
    mockQuery.mockResolvedValue([]);

    const files = ['X.dxf', 'Y.dxf', 'Z.dxf'];
    await findDuplicatePartsBatch(files);

    // query should be called once per file
    expect(mockQuery).toHaveBeenCalledTimes(3);
  });

  it('returns map with multiple files having matches', async () => {
    mockQuery
      .mockResolvedValueOnce([
        makeRow({
          quote_number: 'Q-A',
          parts: [makePart('File1', { unit_cost: 10 })],
        }),
      ])
      .mockResolvedValueOnce([
        makeRow({
          quote_number: 'Q-B',
          parts: [makePart('File2', { unit_cost: 20 })],
        }),
      ])
      .mockResolvedValueOnce([]);

    const result = await findDuplicatePartsBatch(['File1.dxf', 'File2.dxf', 'File3.dxf']);

    expect(result.size).toBe(2);
    expect(result.has('File1.dxf')).toBe(true);
    expect(result.has('File2.dxf')).toBe(true);
    expect(result.has('File3.dxf')).toBe(false);
  });

  it('handles empty fileNames array', async () => {
    const result = await findDuplicatePartsBatch([]);

    expect(result.size).toBe(0);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('gracefully handles query errors for individual files', async () => {
    // First file → DB error (returns []), second file → valid match
    mockQuery
      .mockRejectedValueOnce(new Error('DB error'))
      .mockResolvedValueOnce([
        makeRow({
          quote_number: 'Q-OK',
          parts: [makePart('Good', { unit_cost: 15 })],
        }),
      ]);

    // Suppress console.error from the error handler
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await findDuplicatePartsBatch(['Bad.dxf', 'Good.dxf']);

    expect(result.size).toBe(1);
    expect(result.has('Good.dxf')).toBe(true);
    expect(result.has('Bad.dxf')).toBe(false);

    consoleSpy.mockRestore();
  });
});
