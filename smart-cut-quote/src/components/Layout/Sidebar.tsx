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
  Divider,
  Typography,
} from '@mui/material';
import DashboardIcon from '@mui/icons-material/Dashboard';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import LibraryBooksIcon from '@mui/icons-material/LibraryBooks';
import GridOnIcon from '@mui/icons-material/GridOn';
import AssessmentIcon from '@mui/icons-material/Assessment';
import SettingsIcon from '@mui/icons-material/Settings';
import ArchitectureIcon from '@mui/icons-material/Architecture';
import { useNavigate, useLocation } from 'react-router-dom';
import { useI18n } from '../../i18n';
import SmartHintTooltip from '../Common/SmartHintTooltip';
import type { WorkflowNavId } from '../../data/workflowHints';

export interface SidebarProps {
  onNavigate?: () => void;
  expandedDrawer?: boolean;
}

export default function Sidebar({ onNavigate, expandedDrawer = false }: SidebarProps = {}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();

  const menuItems: Array<{
    id: number;
    label: string;
    icon: React.ReactNode;
    path: string;
    workflowNavId: WorkflowNavId;
  }> = [
    { id: 0, label: t.sidebar.dashboard, icon: <DashboardIcon />, path: '/', workflowNavId: 'nav.dashboard' },
    { id: 6, label: 'Mini CAD', icon: <ArchitectureIcon />, path: '/cad', workflowNavId: 'nav.cad' },
    { id: 1, label: t.sidebar.fileUpload, icon: <UploadFileIcon />, path: '/upload', workflowNavId: 'nav.upload' },
    { id: 2, label: t.sidebar.partLibrary, icon: <LibraryBooksIcon />, path: '/library', workflowNavId: 'nav.library' },
    { id: 3, label: t.sidebar.nesting, icon: <GridOnIcon />, path: '/nesting', workflowNavId: 'nav.nesting' },
    { id: 4, label: t.sidebar.reports, icon: <AssessmentIcon />, path: '/reports', workflowNavId: 'nav.reports' },
    { id: 5, label: t.sidebar.settings, icon: <SettingsIcon />, path: '/settings', workflowNavId: 'nav.settings' },
  ];

  const handleNavigation = (path: string, _stage: number) => {
    navigate(path);
    onNavigate?.();
  };

  return (
    <Box sx={{ overflow: 'auto' }}>
      {/* Logo Box - Top Left Corner */}
      <Box
        sx={{
          bgcolor: expandedDrawer ? '#1976d2' : '#9e9e9e',
          color: 'white',
          p: 2,
          display: 'flex',
          flexDirection: 'column',
          alignItems: expandedDrawer ? 'flex-start' : 'center',
          justifyContent: 'center',
          minHeight: expandedDrawer ? 68 : 80,
          px: expandedDrawer ? 2 : { xs: 1, xl: 2 },
        }}
      >
        <Typography
          variant="h6"
          sx={{
            fontWeight: 'bold',
            textAlign: expandedDrawer ? 'left' : 'center',
            lineHeight: 1.2,
            fontSize: expandedDrawer ? '1.15rem' : { xs: '0.78rem', xl: '1.2rem' },
          }}
        >
          SmartCut
        </Typography>
        <Typography
          variant="caption"
          sx={{
            display: expandedDrawer ? 'block' : { xs: 'none', xl: 'block' },
            fontStyle: 'italic',
            textAlign: expandedDrawer ? 'left' : 'center',
            mt: 0.5,
            opacity: 0.9,
          }}
        >
          {t.sidebar.tagline}
        </Typography>
      </Box>

      <Divider />
      <List>
        {menuItems.map((item) => (
          <ListItem key={item.id} disablePadding>
            <SmartHintTooltip
              workflowNavId={item.workflowNavId}
              fallbackTitle={expandedDrawer ? undefined : item.label}
              placement="right"
            >
              <ListItemButton
                selected={location.pathname === item.path}
                onClick={() => handleNavigation(item.path, item.id)}
                sx={{
                  px: expandedDrawer ? 2 : { xs: 1.5, xl: 2 },
                  minHeight: expandedDrawer ? 46 : undefined,
                  justifyContent: expandedDrawer ? 'flex-start' : { xs: 'center', xl: 'flex-start' },
                }}
              >
                <ListItemIcon
                  sx={{
                    minWidth: expandedDrawer ? 40 : { xs: 0, xl: 48 },
                    justifyContent: 'center',
                  }}
                >
                  {item.icon}
                </ListItemIcon>
                <ListItemText
                  primary={item.label}
                  sx={{ display: expandedDrawer ? 'block' : { xs: 'none', xl: 'block' } }}
                />
              </ListItemButton>
            </SmartHintTooltip>
          </ListItem>
        ))}
      </List>
    </Box>
  );
}
