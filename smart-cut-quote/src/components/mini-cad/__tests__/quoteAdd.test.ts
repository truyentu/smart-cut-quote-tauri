import { beforeEach, describe, expect, it } from 'vitest';
import { useQuoteStore } from '../../../stores/quoteStore';
import type { DxfFile } from '../../../types/quote';

const store = () => useQuoteStore.getState();
const file = (id: string): DxfFile => ({ id, name: `${id}.dxf`, path: `managed/${id}.dxf`, size: 100, quantity: 1, operations: [], selected: true, status: 'ok' });
beforeEach(() => store().resetQuote());
describe('atomic new CAD part admission to quote', () => {
  it('gives unsaved drafts a stable identity and rotates on reset', () => {
    const first = store().draftSessionId; expect(first).toEqual(expect.any(String));
    store().setStage(2); expect(store().draftSessionId).toBe(first);
    store().resetQuote(); expect(store().draftSessionId).not.toBe(first);
  });
  it('appends all parts once, preserving old settings and invalidating derived output', () => {
    const old = { ...file('old'), quantity: 7, materialThickness: 8, operations: ['Bend'] };
    store().addFiles([old]);
    useQuoteStore.setState({ summary: {} as never, nestingResult: {} as never, nestingSvgUrl: 'old', batchedNestingResults: [] });
    const id = store().draftSessionId;
    const added = store().addCadParts(id, 'request1', [file('a'), file('b')]);
    expect(added).toEqual(['a', 'b']);
    expect(store().files).toEqual([old, file('a'), file('b')]);
    expect(store().files[0]).toBe(old);
    expect(store().summary).toBeNull(); expect(store().nestingResult).toBeNull();
    expect(store().nestingSvgUrl).toBeNull(); expect(store().batchedNestingResults).toBeNull();
    expect(store().materialCostsByType).toEqual([]);
    expect(store().addCadParts(id, 'request1', [file('a'), file('b')])).toEqual(added);
    expect(store().files).toHaveLength(3);
  });
  it('rejects stale destination, conflicting receipts and colliding row IDs without mutation', () => {
    const id = store().draftSessionId; store().resetQuote();
    expect(() => store().addCadParts(id, 'request', [file('a')])).toThrow();
    const next = store().draftSessionId;
    store().addCadParts(next, 'request', [file('a')]); const previous = store().files;
    expect(() => store().addCadParts(next, 'request', [file('b')])).toThrow();
    expect(() => store().addCadParts(next, 'other', [file('a')])).toThrow();
    expect(store().files).toBe(previous);
  });
});
