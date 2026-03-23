/**
 * Header component - Top AppBar with title and actions
 */

import { AppBar, Toolbar, Typography, IconButton, Box } from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import SettingsIcon from '@mui/icons-material/Settings';
import { useI18n } from '../../i18n';
import LanguageToggle from './LanguageToggle';

export default function Header() {
  const { t } = useI18n();
  // TODO: Replace placeholder with actual licensed company name from settings/database
  const licensedCompanyName = '[Company Name]';

  return (
    <AppBar
      position="static"
      color="default"
      elevation={1}
      sx={{ zIndex: (theme) => theme.zIndex.drawer + 1 }}
    >
      <Toolbar sx={{ minHeight: 80, height: 80 }}>
        {/* Licensed to company name - Center */}
        <Typography variant="h6" component="div" sx={{ flexGrow: 1 }}>
          <Box component="span" sx={{ fontWeight: 400, color: 'text.secondary' }}>
            {t.header.licensedTo}{' '}
          </Box>
          <Box component="span" sx={{ fontWeight: 600 }}>
            {licensedCompanyName}
          </Box>
        </Typography>

        <Box sx={{ display: 'flex', gap: 1 }}>
          <IconButton color="inherit" title={t.header.saveQuote}>
            <SaveIcon />
          </IconButton>
          <LanguageToggle />
          <IconButton color="inherit" title={t.header.settings}>
            <SettingsIcon />
          </IconButton>
        </Box>
      </Toolbar>
    </AppBar>
  );
}
