'use client';

import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';

export default function LanguageToggle() {
  const { language, toggleLanguage, t } = useI18n();
  const isVi = language === 'vi';

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={toggleLanguage}
      title={isVi ? t.language.switchToEnglish : t.language.switchToVietnamese}
      className="text-xs font-medium px-2 gap-1.5"
    >
      <span className={`${isVi ? 'opacity-100' : 'opacity-40'}`}>🇻🇳</span>
      <span className="text-muted-foreground">/</span>
      <span className={`${!isVi ? 'opacity-100' : 'opacity-40'}`}>🇬🇧</span>
    </Button>
  );
}
