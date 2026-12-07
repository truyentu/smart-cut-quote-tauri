import { beforeEach, expect, it, vi } from 'vitest';
import { getQuoteById, updateQuote } from '../database';
import { updateSavedQuote } from '../quoteService';

vi.mock('../database', () => ({
  createQuote: vi.fn(), updateQuote: vi.fn(), getQuoteById: vi.fn(), getAllQuotes: vi.fn(),
  deleteQuote: vi.fn(), generateQuoteNumber: vi.fn(), getAppSettings: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getQuoteById).mockResolvedValue({ id: 'q', data: JSON.stringify({
    client: { id: 'qa', name: 'QA' }, files: [{ id: 'part' }],
    nestingResult: { itemsPlaced: 7, svgString: 'stale-layout' }, summary: { subtotal: 100, total: 110 },
  }) } as any);
});

it('persists explicit nesting/summary invalidation after a CAD edit', async () => {
  await updateSavedQuote('q', { files: [{ id: 'part', editVersion: 1 }] as any, nestingResult: undefined, summary: undefined });
  const update = vi.mocked(updateQuote).mock.calls[0][1];
  const blob = JSON.parse(update.data!);
  expect(blob.files).toEqual([{ id: 'part', editVersion: 1 }]);
  expect(blob.nestingResult).toBeUndefined();
  expect(blob.summary).toBeUndefined();
  expect(update).toMatchObject({ subtotal: 0, total: 0 });
});

it('keeps geometry and calculation data when only notes are updated', async () => {
  await updateSavedQuote('q', { notes: 'reviewed' });
  const update = vi.mocked(updateQuote).mock.calls[0][1];
  const blob = JSON.parse(update.data!);
  expect(blob.nestingResult.svgString).toBe('stale-layout');
  expect(blob.summary.total).toBe(110);
  expect(update).not.toHaveProperty('total');
});
