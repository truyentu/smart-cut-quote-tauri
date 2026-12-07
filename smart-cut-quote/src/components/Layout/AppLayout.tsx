/**
 * AppLayout component - Main application layout
 * Combines Sidebar, Header, Stepper, and Mobile Companion Shell (Bottom Nav / Sticky Action Bar)
 *
 * - PC (>= 1024px) & Desktop Windows (.EXE / .MSI): 100% original permanent Sidebar + Header + Stepper.
 * - Tablet (768–1023px on Web): Compact 68px left Rail.
 * - Mobile (< 768px on Web): Permanent Sidebar hidden, slide-over Drawer via Header ☰,
 *   100dvh + env(safe-area-inset-bottom), 4-tab Bottom Navigation Bar on Hub pages,
 *   and Sticky Thumb Action Bar slot on the 4 quote workflow routes (/upload → /library → /nesting → /summary).
 */

import React, { useMemo, useState } from 'react';
import {
  Box,
  ButtonBase,
  Divider,
  Drawer,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Typography,
} from '@mui/material';
import DashboardIcon from '@mui/icons-material/Dashboard';
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutline';
import AssessmentIcon from '@mui/icons-material/Assessment';
import SettingsIcon from '@mui/icons-material/Settings';
import FeedbackOutlinedIcon from '@mui/icons-material/FeedbackOutlined';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import InstallMobileIcon from '@mui/icons-material/InstallMobile';
import { useLocation, useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
import Header from './Header';
import Stepper from './Stepper';
import LanguageToggle from './LanguageToggle';
import { MobileShellContext, isQuoteWorkflowRoute } from './MobileShellContext';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import { useI18n } from '../../i18n';
import { isWebPlatform } from '../../platform';
import { openWebAuthModal } from '../../services/webGuestMode';
import type { LicenseState } from '../../services/licenseService';
import { AccountOfferBanner } from '../SaaS/AccountNotifications';

interface AppLayoutProps {
  children: React.ReactNode;
  licenseState: LicenseState | null;
  onLicenseStateChange?: (state: LicenseState) => void;
}

const DRAWER_WIDTH = {
  tablet: 68,
  compact: 72,
  full: 224,
};

export default function AppLayout({
  children,
  licenseState,
  onLicenseStateChange,
}: AppLayoutProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const navigate = useNavigate();
  const location = useLocation();
  const webMode = isWebPlatform();
  const { isMobile, isTablet } = useResponsiveLayout();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [actionBarSlot, setActionBarSlot] = useState<HTMLDivElement | null>(null);

  const inQuoteFlow = isQuoteWorkflowRoute(location.pathname);
  const isWebGuest = webMode && licenseState?.state === 'NotActivated';
  const isWebPendingZalo = webMode && licenseState?.state === 'PendingZalo';

  const contextValue = useMemo(
    () => ({ actionBarSlot: isMobile && inQuoteFlow ? actionBarSlot : null }),
    [isMobile, inQuoteFlow, actionBarSlot],
  );

  const bottomTabs = [
    {
      key: 'dashboard',
      label: isVi ? 'Tổng quan' : 'Home',
      icon: <DashboardIcon fontSize="small" />,
      path: '/',
      active: location.pathname === '/',
    },
    {
      key: 'quote',
      label: isVi ? 'Báo giá' : 'Quote',
      icon: <AddCircleOutlineIcon fontSize="small" />,
      path: '/upload',
      active: inQuoteFlow || location.pathname === '/client',
    },
    {
      key: 'reports',
      label: isVi ? 'Báo cáo' : 'Reports',
      icon: <AssessmentIcon fontSize="small" />,
      path: '/reports',
      active: location.pathname === '/reports',
    },
    {
      key: 'settings',
      label: isVi ? 'Cài đặt' : 'Settings',
      icon: <SettingsIcon fontSize="small" />,
      path: '/settings',
      active: location.pathname === '/settings',
    },
  ];

  const permanentDrawerWidth = isTablet
    ? DRAWER_WIDTH.tablet
    : { xs: DRAWER_WIDTH.compact, xl: DRAWER_WIDTH.full };

  return (
    <MobileShellContext.Provider value={contextValue}>
      <Box
        sx={{
          display: 'flex',
          height: isMobile || isTablet ? '100dvh' : '100vh',
          maxWidth: '100vw',
          overflow: 'hidden',
        }}
      >
        {/* Permanent Sidebar: Hidden completely on Mobile (< 768px), 68px Rail on Tablet, 72px/224px on PC & Desktop */}
        {!isMobile && (
          <Drawer
            variant="permanent"
            data-testid={isTablet ? 'tablet-sidebar-rail' : 'desktop-sidebar'}
            sx={{
              width: permanentDrawerWidth,
              flexShrink: 0,
              '& .MuiDrawer-paper': {
                width: permanentDrawerWidth,
                boxSizing: 'border-box',
                overflowX: 'hidden',
              },
            }}
          >
            <Sidebar />
          </Drawer>
        )}

        {/* Mobile Slide-Over Navigation Drawer (< 768px only) */}
        {isMobile && (
          <Drawer
            anchor="left"
            open={mobileDrawerOpen}
            onClose={() => setMobileDrawerOpen(false)}
            data-testid="mobile-nav-drawer"
            PaperProps={{
              sx: {
                width: 272,
                maxWidth: '84vw',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                pb: 'env(safe-area-inset-bottom, 0px)',
              },
            }}
          >
            <Box sx={{ overflowY: 'auto' }}>
              <Sidebar expandedDrawer onNavigate={() => setMobileDrawerOpen(false)} />
              <Divider sx={{ my: 0.5 }} />
              <List dense>
                <ListItem disablePadding>
                  <ListItemButton
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      if (isWebGuest || isWebPendingZalo) {
                        openWebAuthModal({ initialTab: 'register', reason: 'header_cta' });
                      } else if (typeof window !== 'undefined') {
                        window.dispatchEvent(new CustomEvent('smartcut-open-saas-account'));
                      }
                    }}
                    sx={{ minHeight: 44 }}
                  >
                    <ListItemIcon sx={{ minWidth: 40 }}>
                      <AccountCircleOutlinedIcon color="primary" />
                    </ListItemIcon>
                    <ListItemText
                      primary={
                        isWebGuest
                          ? isVi
                            ? 'Đăng ký / Đăng nhập (Miễn phí)'
                            : 'Sign Up / Sign In (Free)'
                          : isWebPendingZalo
                            ? isVi
                              ? 'Xem mã xác thực Zalo'
                              : 'View Zalo Verification Code'
                            : isVi
                              ? 'Tài khoản & Bản quyền'
                              : 'Account & License'
                      }
                    />
                  </ListItemButton>
                </ListItem>
                <ListItem disablePadding>
                  <ListItemButton
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      if (typeof window !== 'undefined') {
                        window.dispatchEvent(new CustomEvent('smartcut-open-feedback'));
                      }
                    }}
                    sx={{ minHeight: 44 }}
                  >
                    <ListItemIcon sx={{ minWidth: 40 }}>
                      <FeedbackOutlinedIcon color="action" />
                    </ListItemIcon>
                    <ListItemText primary={isVi ? 'Góp ý & Hỗ trợ Zalo' : 'Feedback & Support'} />
                  </ListItemButton>
                </ListItem>
              </List>
            </Box>

            <Box sx={{ p: 1.5, borderTop: '1px solid #e2e8f0', bgcolor: '#F8FAFC' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                <Typography variant="caption" color="text.secondary" fontWeight={600}>
                  {isVi ? 'Ngôn ngữ hiển thị' : 'Language'}
                </Typography>
                <LanguageToggle />
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.75, color: 'text.secondary' }}>
                <InstallMobileIcon sx={{ fontSize: 16, mt: 0.15, color: 'primary.main' }} />
                <Typography variant="caption" sx={{ fontSize: '0.7rem', lineHeight: 1.35 }}>
                  {isVi
                    ? 'Thêm ra Màn hình chính (Share → Add to Home Screen) để mở SmartCut như app.'
                    : 'Add to Home Screen from browser menu to use SmartCut like a native app.'}
                </Typography>
              </Box>
            </Box>
          </Drawer>
        )}

        {/* Main content area */}
        <Box
          sx={{
            flexGrow: 1,
            minWidth: 0,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <Header
            licenseState={licenseState}
            onLicenseStateChange={onLicenseStateChange}
            onOpenMobileMenu={() => setMobileDrawerOpen(true)}
          />
          <Stepper />
          <Box
            component="main"
            sx={{
              flexGrow: 1,
              minHeight: 0,
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              overflowY: 'auto',
              overflowX: isMobile ? 'hidden' : 'auto',
              p: isMobile ? 1.25 : { xs: 1, md: 1.5, xl: 2 },
              backgroundColor: isMobile ? '#F5F7FA' : '#fafafa',
            }}
          >
            <AccountOfferBanner />
            {children}
          </Box>

          {/* Mobile Bottom Chrome: Sticky Thumb Action Bar on Quote routes OR 4-Tab Bottom Navigation on Hub routes */}
          {isMobile && (
            <Box
              sx={{
                flexShrink: 0,
                bgcolor: '#ffffff',
                borderTop: '1px solid #e2e8f0',
                pb: 'env(safe-area-inset-bottom, 0px)',
                boxShadow: '0 -2px 10px rgba(15, 23, 42, 0.05)',
                zIndex: 15,
              }}
            >
              {inQuoteFlow ? (
                <Box
                  ref={setActionBarSlot}
                  data-testid="mobile-sticky-action-slot"
                  sx={{ width: '100%' }}
                />
              ) : (
                <Box
                  component="nav"
                  aria-label="Mobile bottom navigation"
                  data-testid="mobile-bottom-nav"
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                    height: 58,
                    px: 0.5,
                  }}
                >
                  {bottomTabs.map((tab) => (
                    <ButtonBase
                      key={tab.key}
                      data-testid={`mobile-nav-${tab.key}`}
                      onClick={() => navigate(tab.path)}
                      sx={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 0.25,
                        color: tab.active ? '#1976d2' : '#64748B',
                        fontWeight: tab.active ? 700 : 500,
                        borderRadius: 1.5,
                      }}
                    >
                      {tab.icon}
                      <Typography
                        variant="caption"
                        sx={{
                          fontSize: '0.68rem',
                          fontWeight: tab.active ? 700 : 600,
                          lineHeight: 1.1,
                          color: 'inherit',
                        }}
                      >
                        {tab.label}
                      </Typography>
                    </ButtonBase>
                  ))}
                </Box>
              )}
            </Box>
          )}
        </Box>
      </Box>
    </MobileShellContext.Provider>
  );
}
