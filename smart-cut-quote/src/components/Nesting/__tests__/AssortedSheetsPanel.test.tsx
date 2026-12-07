import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import AssortedSheetsPanel, {
  createDefaultOddSheetRow,
  type AssortedSheetRow,
} from '../AssortedSheetsPanel';
import type { MaterialRemnant } from '@smart-cut/core/database';

const sampleSavedRemnants: MaterialRemnant[] = [
  {
    id: 'rem_1',
    material_group: 'Mild Steel',
    material_grade: 'SS400',
    material_thickness: 3,
    width: 1220,
    height: 920,
    quantity: 2,
    label: 'Remnant 1220x920',
    is_remnant: 1,
  },
];

describe('AssortedSheetsPanel (Phase 5B Progressive Disclosure)', () => {
  it('shows compact Tier 1 toggle and saved-remnant quick-load banner when collapsed', () => {
    const onLoadSaved = vi.fn();
    render(
      <AssortedSheetsPanel
        enabled={false}
        onToggleEnabled={vi.fn()}
        rows={[]}
        onChangeRows={vi.fn()}
        allowStandardFallback={true}
        onToggleFallback={vi.fn()}
        savedRemnants={sampleSavedRemnants}
        onLoadSavedRemnants={onLoadSaved}
        standardSizeLabel="1220×2440"
      />
    );

    expect(screen.getByText(/2/)).toBeInTheDocument();
    const quickBtn = screen.getByRole('button', { name: /nạp nhanh|quick load/i });
    fireEvent.click(quickBtn);
    expect(onLoadSaved).toHaveBeenCalledTimes(1);
  });

  it('renders Tier 2 rows, toggles remnant priority, adds sheets, and toggles fallback', () => {
    const onChangeRows = vi.fn();
    const onToggleFallback = vi.fn();
    const initialRow: AssortedSheetRow = createDefaultOddSheetRow(1500, 1000, 2, true);

    render(
      <AssortedSheetsPanel
        enabled={true}
        onToggleEnabled={vi.fn()}
        rows={[initialRow]}
        onChangeRows={onChangeRows}
        allowStandardFallback={false}
        onToggleFallback={onToggleFallback}
        savedRemnants={sampleSavedRemnants}
        onLoadSavedRemnants={vi.fn()}
        standardSizeLabel="1220×2440"
      />
    );

    // Displays area 1.50 m²
    expect(screen.getByText('1.50 m²')).toBeInTheDocument();

    // Clicking Remnant priority chip toggles isRemnant to false
    const priorityChip = screen.getByText(/đề-xê \(ưu tiên\)|remnant \(priority\)/i);
    fireEvent.click(priorityChip);
    expect(onChangeRows).toHaveBeenCalledWith([
      expect.objectContaining({ id: initialRow.id, isRemnant: false }),
    ]);

    // Clicking Add Sheet appends a new row
    const addBtn = screen.getByRole('button', { name: /thêm tấm lẻ|add sheet/i });
    fireEvent.click(addBtn);
    expect(onChangeRows).toHaveBeenLastCalledWith(
      expect.arrayContaining([
        initialRow,
        expect.objectContaining({ width: 1500, height: 1000, isRemnant: false }),
      ])
    );

    // Clicking remove icon removes the row
    const removeBtn = screen.getByRole('button', { name: 'remove-sheet' });
    fireEvent.click(removeBtn);
    expect(onChangeRows).toHaveBeenLastCalledWith([]);
  });
});
