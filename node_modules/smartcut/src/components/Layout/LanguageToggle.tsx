import { IconButton, Tooltip } from '@mui/material';
import { useI18n } from '../../i18n';
import vnFlag from '../../assets/flags/vn.svg';
import gbFlag from '../../assets/flags/gb.svg';

export default function LanguageToggle() {
  const { language, toggleLanguage, t } = useI18n();
  const isVi = language === 'vi';

  return (
    <Tooltip title={isVi ? t.language.switchToEnglish : t.language.switchToVietnamese}>
      <IconButton onClick={toggleLanguage} size="small" sx={{ p: 0.5 }}>
        <img
          src={isVi ? vnFlag : gbFlag}
          alt={isVi ? 'Tiếng Việt' : 'English'}
          width={28}
          height={20}
          style={{ borderRadius: 2, objectFit: 'cover', border: '1px solid #ddd' }}
        />
      </IconButton>
    </Tooltip>
  );
}
