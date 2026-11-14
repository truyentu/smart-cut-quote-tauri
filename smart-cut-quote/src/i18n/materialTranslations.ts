/**
 * Translation map for material group names stored in DB (English)
 * to the user's selected language display.
 */
import type { Language } from './store';

const MATERIAL_NAME_MAP: Record<string, Record<Language, string>> = {
  'Mild Steel': { en: 'Mild Steel', vi: 'Thép thường' },
  'Stainless Steel': { en: 'Stainless Steel', vi: 'Thép không gỉ' },
  'Aluminum': { en: 'Aluminum', vi: 'Nhôm' },
  'Copper': { en: 'Copper', vi: 'Đồng' },
  'Brass': { en: 'Brass', vi: 'Đồng thau' },
};

export function translateMaterialName(name: string, lang: Language): string {
  const entry = MATERIAL_NAME_MAP[name];
  if (!entry) return name;
  return entry[lang] || name;
}
