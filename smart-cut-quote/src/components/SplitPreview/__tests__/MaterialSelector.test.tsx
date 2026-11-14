import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import MaterialSelector from '../MaterialSelector';
import type { SplitPreviewMaterial } from '../../../lib/dxf-converter/types';

vi.mock('../../../i18n', async () => {
  const viLocale = (await import('../../../i18n/locales/vi')).default;
  const { translateMaterialName } = await import('../../../i18n/materialTranslations');

  return {
    useI18n: () => ({ t: viLocale, language: 'vi' }),
    translateMaterialName,
  };
});

const materials: SplitPreviewMaterial[] = [
  {
    id: 'al-1',
    group: 'Aluminum',
    grade: '6061',
    thickness: 2,
    density: 2700,
    pricePerKg: 90000,
    cuttingSpeed: 5000,
    pierceTime: 0.2,
    sheetWidth: 1500,
    sheetHeight: 3000,
  },
  {
    id: 'ms-1',
    group: 'Mild Steel',
    grade: 'A36',
    thickness: 3,
    density: 7850,
    pricePerKg: 17500,
    cuttingSpeed: 2000,
    pierceTime: 0.5,
    sheetWidth: 1500,
    sheetHeight: 6000,
  },
  {
    id: 'ss-1',
    group: 'Stainless Steel',
    grade: '304',
    thickness: 1.5,
    density: 8000,
    pricePerKg: 65000,
    cuttingSpeed: 1800,
    pierceTime: 0.4,
    sheetWidth: 1500,
    sheetHeight: 3000,
  },
];

describe('MaterialSelector', () => {
  it('hiển thị tên nhóm vật liệu bằng tiếng Việt khi UI đang chọn tiếng Việt', () => {
    render(<MaterialSelector materials={materials} onChange={() => {}} />);

    fireEvent.mouseDown(screen.getByRole('combobox', { name: /vật liệu/i }));
    const listbox = screen.getByRole('listbox');

    expect(within(listbox).getByText('Nhôm')).toBeInTheDocument();
    expect(within(listbox).getByText('Thép thường')).toBeInTheDocument();
    expect(within(listbox).getByText('Thép không gỉ')).toBeInTheDocument();
    expect(within(listbox).queryByText('Aluminum')).not.toBeInTheDocument();
    expect(within(listbox).queryByText('Mild Steel')).not.toBeInTheDocument();
    expect(within(listbox).queryByText('Stainless Steel')).not.toBeInTheDocument();
  });
});
