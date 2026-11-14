/**
 * Header component - Top AppBar with title and actions
 */

import { AppBar, Toolbar, Typography, IconButton, Box } from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import SettingsIcon from '@mui/icons-material/Settings';
import { useI18n } from '../../i18n';
import LanguageToggle from './LanguageToggle';
import LicenseStatusBadge from '../License/LicenseStatusBadge';
import type { LicenseState } from '../../services/licenseService';

interface HeaderProps {
  licenseState: LicenseState | null;
}

export default function Header({ licenseState }: HeaderProps) {
  const { t } = useI18n();
  const licensedCompanyName = licenseState?.state === 'Active' ? licenseState.license_key : '[Company Name]';

  return (
    <AppBar
      position="static"
      color="default"
      elevation={1}
      sx={{ zIndex: (theme) => theme.zIndex.drawer + 1 }}
    >
      <Toolbar sx={{ minHeight: { xs: 56, xl: 64 }, height: { xs: 56, xl: 64 }, px: { xs: 2, xl: 3 } }}>
        {/* Licensed to company name - Center */}
        <Typography variant="h6" component="div" noWrap sx={{ flexGrow: 1, fontSize: { xs: '1rem', xl: '1.25rem' } }}>
          <Box component="span" sx={{ fontWeight: 400, color: 'text.secondary' }}>
            {t.header.licensedTo}{' '}
          </Box>
          <Box component="span" sx={{ fontWeight: 600 }}>
            {licensedCompanyName}
          </Box>
        </Typography>

        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
          <LicenseStatusBadge state={licenseState} />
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
