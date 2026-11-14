/**
 * Sidebar component - Navigation menu
 */

import {
  Box,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Toolbar,
  Divider,
  Typography,
} from '@mui/material';
import DashboardIcon from '@mui/icons-material/Dashboard';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import LibraryBooksIcon from '@mui/icons-material/LibraryBooks';
import GridOnIcon from '@mui/icons-material/GridOn';
import AssessmentIcon from '@mui/icons-material/Assessment';
import SettingsIcon from '@mui/icons-material/Settings';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQuoteStore } from '../../stores/quoteStore';
import { useI18n } from '../../i18n';

export default function Sidebar() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const currentStage = useQuoteStore((state) => state.currentStage);

  const menuItems = [
    { id: 0, label: t.sidebar.dashboard, icon: <DashboardIcon />, path: '/' },
    { id: 1, label: t.sidebar.fileUpload, icon: <UploadFileIcon />, path: '/upload' },
    { id: 2, label: t.sidebar.partLibrary, icon: <LibraryBooksIcon />, path: '/library' },
    { id: 3, label: t.sidebar.nesting, icon: <GridOnIcon />, path: '/nesting' },
    { id: 4, label: t.sidebar.reports, icon: <AssessmentIcon />, path: '/reports' },
    { id: 5, label: t.sidebar.settings, icon: <SettingsIcon />, path: '/settings' },
  ];

  const handleNavigation = (path: string, stage: number) => {
    navigate(path);
  };

  return (
    <Box sx={{ overflow: 'auto' }}>
      {/* Logo Box - Top Left Corner */}
      <Box
        sx={{
          bgcolor: '#9e9e9e',
          color: 'white',
          p: 2,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: 80,
          px: { xs: 1, xl: 2 },
        }}
      >
        <Typography variant="h6" sx={{ fontWeight: 'bold', textAlign: 'center', lineHeight: 1.2, fontSize: { xs: '0.8rem', xl: '1.25rem' } }}>
          SmartQ
        </Typography>
        <Typography variant="caption" sx={{ display: { xs: 'none', xl: 'block' }, fontStyle: 'italic', textAlign: 'center', mt: 0.5 }}>
          {t.sidebar.tagline}
        </Typography>
      </Box>

      <Divider />
      <List>
        {menuItems.map((item) => (
          <ListItem key={item.id} disablePadding>
            <ListItemButton
              selected={location.pathname === item.path}
              onClick={() => handleNavigation(item.path, item.id)}
              sx={{ px: { xs: 1.5, xl: 2 }, justifyContent: { xs: 'center', xl: 'flex-start' } }}
            >
              <ListItemIcon sx={{ minWidth: { xs: 0, xl: 56 }, justifyContent: 'center' }}>
                {item.icon}
              </ListItemIcon>
              <ListItemText primary={item.label} sx={{ display: { xs: 'none', xl: 'block' } }} />
            </ListItemButton>
          </ListItem>
        ))}
      </List>
    </Box>
  );
}
