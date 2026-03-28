import { create } from 'zustand';
import en, { type Translations } from './en';
import vi from './vi';

export type Language = 'en' | 'vi';

interface I18nState {
  language: Language;
  t: Translations;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
}

const translations: Record<Language, Translations> = { en, vi };

const STORAGE_KEY = 'app-language';

function getSavedLanguage(): Language {
  if (typeof window === 'undefined') return 'vi';
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'vi') return saved;
  } catch {}
  return 'vi';
}

export const useI18n = create<I18nState>((set, get) => {
  const initialLang = getSavedLanguage();
  return {
    language: initialLang,
    t: translations[initialLang],
    setLanguage: (lang: Language) => {
      localStorage.setItem(STORAGE_KEY, lang);
      set({ language: lang, t: translations[lang] });
    },
    toggleLanguage: () => {
      const newLang = get().language === 'en' ? 'vi' : 'en';
      localStorage.setItem(STORAGE_KEY, newLang);
      set({ language: newLang, t: translations[newLang] });
    },
  };
});

export type { Translations };
