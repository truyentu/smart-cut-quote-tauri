export type Lang = 'vi' | 'en';

export interface LocalizedText {
  vi: string;
  en: string;
}

export const SITE_CONFIG = {
  brandName: 'KamiraIndustries',
  productName: 'SmartCut',
  windowTitle: 'SmartCut — KamiraIndustries',
  earlyAccessLabel: {
    vi: 'Miễn phí trải nghiệm sớm - Đầy đủ tính năng',
    en: 'Free Early Access — Full Features',
  },
  zaloPhone: '0377472967',
  zaloPhoneFormatted: '0377 472 967',
  zaloUrl: 'https://zalo.me/0377472967',
  telUrl: 'tel:0377472967',
  webAppUrl: 'https://smartcut-app.pages.dev/',
  installers: {
    exe: {
      filename: 'SmartCut-KamiraIndustries-x64-setup.exe',
      href: '/downloads/SmartCut-KamiraIndustries-x64-setup.exe?v=5',
      formatLabel: 'Windows Installer (.exe — NSIS)',
      osRequirement: 'Windows 10 / 11 (64-bit)',
      sizeApprox: '~16.3 MB',
    },
    msi: {
      filename: 'SmartCut-KamiraIndustries-x64.msi',
      href: '/downloads/SmartCut-KamiraIndustries-x64.msi?v=5',
      formatLabel: 'Enterprise Package (.msi — WiX)',
      osRequirement: 'Windows 10 / 11 (64-bit)',
      sizeApprox: '~19.6 MB',
    },
  },
} as const;

export function pickLang(text: LocalizedText, lang: Lang): string {
  return text[lang];
}
