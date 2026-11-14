/**
 * AppLayout component - Main application layout
 * Combines Sidebar, Header, and Stepper as per IMPLEMENTATION_PLAN.md section 6.1
 */

import React from 'react';
import { Box, Drawer } from '@mui/material';
import Sidebar from './Sidebar';
import Header from './Header';
import Stepper from './Stepper';
import type { LicenseState } from '../../services/licenseService';

interface AppLayoutProps {
  children: React.ReactNode;
  licenseState: LicenseState | null;
}

const DRAWER_WIDTH = {
  compact: 72,
  full: 240,
};

export default function AppLayout({ children, licenseState }: AppLayoutProps) {
  return (
    <Box sx={{ display: 'flex', height: '100vh', overflow: 'hidden' }}>
      {/* Sidebar */}
      <Drawer
        variant="permanent"
        sx={{
          width: { xs: DRAWER_WIDTH.compact, xl: DRAWER_WIDTH.full },
          flexShrink: 0,
          '& .MuiDrawer-paper': {
            width: { xs: DRAWER_WIDTH.compact, xl: DRAWER_WIDTH.full },
            boxSizing: 'border-box',
            overflowX: 'hidden',
          }
        }}
      >
        <Sidebar />
      </Drawer>

      {/* Main content area */}
      <Box sx={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <Header licenseState={licenseState} />
        <Stepper />
        <Box
          component="main"
          sx={{
            flexGrow: 1,
            minHeight: 0,
            minWidth: 0,
            overflow: 'auto',
            p: { xs: 1, lg: 2 },
            backgroundColor: '#fafafa'
          }}
        >
          {children}
        </Box>
      </Box>
    </Box>
  );
}
