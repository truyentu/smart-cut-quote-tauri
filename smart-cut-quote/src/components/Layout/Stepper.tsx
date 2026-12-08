/**
 * Stepper component - Progress indicator for quote stages
 * 4 icons: Upload → Library → Nesting → Summary
 * Dashboard is not included in stepper
 */

import { Box, ButtonBase, styled } from '@mui/material';
import { useNavigate, useLocation } from 'react-router-dom';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import SettingsIcon from '@mui/icons-material/Settings';
import GridViewIcon from '@mui/icons-material/GridView';
import DescriptionIcon from '@mui/icons-material/Description';
import { useI18n } from '../../i18n';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import SmartHintTooltip from '../Common/SmartHintTooltip';
import type { WorkflowNavId } from '../../data/workflowHints';

const StepperContainer = styled(Box)(({ theme }) => ({
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  flexShrink: 0,
  gap: theme.spacing(1),
  padding: theme.spacing(0.75, 2),
  backgroundColor: '#f8f9fa',
  borderBottom: '1px solid #e0e0e0',
  overflowX: 'auto',
  overflowY: 'hidden',
  '@media (max-height: 820px)': {
    padding: theme.spacing(0.4, 1.5),
    gap: theme.spacing(0.5),
  },
  [theme.breakpoints.up('xl')]: {
    padding: theme.spacing(1.25, 4),
    gap: theme.spacing(2),
  },
}));

const StepItem = styled(Box, {
  shouldForwardProp: (prop) => prop !== 'active' && prop !== 'completed',
})<{ active?: boolean; completed?: boolean }>(
  ({ active, completed }) => ({
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    cursor: 'pointer',
    padding: '4px 10px',
    borderRadius: '8px',
    transition: 'all 0.2s ease',
    opacity: active ? 1 : completed ? 0.8 : 0.4,
    '@media (max-height: 820px)': {
      padding: '2px 8px',
    },
    '&:hover': {
      opacity: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.04)',
    },
  })
);

const IconWrapper = styled(Box, {
  shouldForwardProp: (prop) => prop !== 'active',
})<{ active?: boolean }>(({ active, theme }) => ({
  width: 40,
  height: 40,
  borderRadius: '50%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  backgroundColor: active ? '#1976d2' : '#e0e0e0',
  color: active ? '#fff' : '#666',
  marginBottom: 4,
  transition: 'all 0.2s ease',
  '& svg': {
    fontSize: 22,
  },
  '@media (max-height: 820px)': {
    width: 32,
    height: 32,
    marginBottom: 2,
    '& svg': {
      fontSize: 18,
    },
  },
  [theme.breakpoints.up('xl')]: {
    width: 52,
    height: 52,
    marginBottom: 5,
    '& svg': {
      fontSize: 28,
    },
  },
}));

const StepLabel = styled('span', {
  shouldForwardProp: (prop) => prop !== 'active',
})<{ active?: boolean }>(({ active }) => ({
  fontSize: 12,
  fontWeight: active ? 600 : 400,
  color: active ? '#1976d2' : '#666',
  whiteSpace: 'nowrap',
  '@media (max-height: 820px)': {
    fontSize: 11,
  },
}));

const Connector = styled(Box, {
  shouldForwardProp: (prop) => prop !== 'completed',
})<{ completed?: boolean }>(({ completed, theme }) => ({
  width: 64,
  height: 3,
  backgroundColor: completed ? '#1976d2' : '#e0e0e0',
  margin: '0 6px',
  marginBottom: 22,
  '@media (max-height: 820px)': {
    width: 44,
    margin: '0 4px',
    marginBottom: 17,
  },
  [theme.breakpoints.up('xl')]: {
    width: 112,
    margin: '0 14px',
    marginBottom: 26,
  },
}));

export default function Stepper() {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const navigate = useNavigate();
  const location = useLocation();
  const { isMobile } = useResponsiveLayout();

  const steps: Array<{
    label: string;
    shortLabel: string;
    path: string;
    icon: typeof UploadFileIcon;
    workflowNavId: WorkflowNavId;
  }> = [
    { label: t.stepper.upload, shortLabel: isVi ? '1. File' : '1. Files', path: '/upload', icon: UploadFileIcon, workflowNavId: 'nav.upload' },
    { label: t.stepper.library, shortLabel: isVi ? '2. Chi tiết' : '2. Parts', path: '/library', icon: SettingsIcon, workflowNavId: 'nav.library' },
    { label: t.stepper.nesting, shortLabel: isVi ? '3. Xếp phôi' : '3. Nest', path: '/nesting', icon: GridViewIcon, workflowNavId: 'nav.nesting' },
    { label: t.stepper.summary, shortLabel: isVi ? '4. Báo giá' : '4. Quote', path: '/summary', icon: DescriptionIcon, workflowNavId: 'nav.summary' },
  ];

  // Find current step index based on path
  const currentStepIndex = steps.findIndex((step) => step.path === location.pathname);

  // On Mobile (< 768px): show compact single-row stepper ONLY on the 4 quote workflow routes
  if (isMobile) {
    if (currentStepIndex === -1) {
      return null;
    }
    return (
      <Box
        data-testid="mobile-stepper"
        sx={{
          px: 1,
          py: 0.75,
          bgcolor: '#ffffff',
          borderBottom: '1px solid #e2e8f0',
          flexShrink: 0,
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: 0.5,
        }}
      >
        {steps.map((step, index) => {
          const isActive = index === currentStepIndex;
          const isCompleted = index < currentStepIndex;
          return (
            <ButtonBase
              key={step.path}
              onClick={() => navigate(step.path)}
              data-testid={`mobile-step-${index + 1}`}
              sx={{
                minHeight: 34,
                px: 0.5,
                py: 0.5,
                borderRadius: 1.5,
                fontSize: '0.72rem',
                fontWeight: 700,
                lineHeight: 1.15,
                textAlign: 'center',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                bgcolor: isActive ? '#1976d2' : isCompleted ? '#EFF6FF' : '#F1F5F9',
                color: isActive ? '#ffffff' : isCompleted ? '#1D4ED8' : '#64748B',
                transition: 'all 0.15s ease',
              }}
            >
              <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {step.shortLabel}
              </Box>
            </ButtonBase>
          );
        })}
      </Box>
    );
  }

  // Don't show stepper on settings page only
  if (location.pathname === '/settings') {
    return null;
  }

  const handleStep = (path: string) => {
    navigate(path);
  };

  return (
    <StepperContainer>
      {steps.map((step, index) => {
        const Icon = step.icon;
        const isActive = index === currentStepIndex;
        const isCompleted = index < currentStepIndex;

        return (
          <Box key={step.label} sx={{ display: 'flex', alignItems: 'center' }}>
            <SmartHintTooltip workflowNavId={step.workflowNavId} placement="bottom">
              <StepItem
                active={isActive}
                completed={isCompleted}
                onClick={() => handleStep(step.path)}
              >
                <IconWrapper active={isActive || isCompleted}>
                  <Icon />
                </IconWrapper>
                <StepLabel active={isActive}>{step.label}</StepLabel>
              </StepItem>
            </SmartHintTooltip>
            {index < steps.length - 1 && <Connector completed={isCompleted} />}
          </Box>
        );
      })}
    </StepperContainer>
  );
}
