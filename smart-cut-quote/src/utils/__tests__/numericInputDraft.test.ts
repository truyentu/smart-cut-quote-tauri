import { describe, expect, it } from 'vitest';
import { finalizeNumericDraft, parseNumericDraft } from '../numericInputDraft';

describe('numericInputDraft', () => {
  it('allows clearing a field to empty string without snapping back to 1', () => {
    expect(parseNumericDraft('', { min: 1, max: 99999 })).toEqual({
      draft: '',
      parsed: null,
    });
    expect(parseNumericDraft('3', { min: 1, max: 99999 })).toEqual({
      draft: '3',
      parsed: 3,
    });
  });

  it('strips leading zeros so 01220 becomes 1220 and 010 becomes 10', () => {
    expect(parseNumericDraft('01220', { min: 100, max: 20000 })).toEqual({
      draft: '1220',
      parsed: 1220,
    });
    expect(parseNumericDraft('010', { min: 1, max: 600 })).toEqual({
      draft: '10',
      parsed: 10,
    });
  });

  it('clamps or restores fallback cleanly on blur', () => {
    expect(finalizeNumericDraft('', 5, { min: 1, max: 99999 })).toEqual({
      draft: '5',
      value: 5,
    });
    expect(finalizeNumericDraft('0', 1220, { min: 100, max: 20000 })).toEqual({
      draft: '100',
      value: 100,
    });
  });
});
