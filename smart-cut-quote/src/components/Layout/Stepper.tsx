/**
 * Stepper component - Progress indicator for quote stages
 * 4 icons: Upload → Library → Nesting → Summary
 * Dashboard is not included in stepper
 */

import { Box, styled } from '@mui/material';
import { useNavigate, useLocation } from 'react-router-dom';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import SettingsIcon from '@mui/icons-material/Settings';
import GridViewIcon from '@mui/icons-material/GridView';
import DescriptionIcon from '@mui/icons-material/Description';
import { useI18n } from '../../i18n';

const StepperContainer = styled(Box)(({ theme }) => ({
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  gap: theme.spacing(1),
  padding: theme.spacing(1, 2),
  backgroundColor: '#f8f9fa',
  borderBottom: '1px solid #e0e0e0',
  overflowX: 'auto',
  overflowY: 'hidden',
  [theme.breakpoints.up('xl')]: {
    padding: theme.spacing(1.5, 4),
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
    '&:hover': {
      opacity: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.04)',
    },
  })
);

const IconWrapper = styled(Box, {
  shouldForwardProp: (prop) => prop !== 'active',
})<{ active?: boolean }>(({ active, theme }) => ({
  width: 44,
  height: 44,
  borderRadius: '50%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  backgroundColor: active ? '#1976d2' : '#e0e0e0',
  color: active ? '#fff' : '#666',
  marginBottom: 4,
  transition: 'all 0.2s ease',
  '& svg': {
    fontSize: 24,
  },
  [theme.breakpoints.up('xl')]: {
    width: 56,
    height: 56,
    marginBottom: 6,
    '& svg': {
      fontSize: 30,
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
}));

const Connector = styled(Box, {
  shouldForwardProp: (prop) => prop !== 'completed',
})<{ completed?: boolean }>(({ completed, theme }) => ({
  width: 72,
  height: 3,
  backgroundColor: completed ? '#1976d2' : '#e0e0e0',
  margin: '0 8px',
  marginBottom: 24,
  [theme.breakpoints.up('xl')]: {
    width: 120,
    margin: '0 16px',
    marginBottom: 28,
  },
}));

export default function Stepper() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();

  const steps = [
    { label: t.stepper.upload, path: '/upload', icon: UploadFileIcon },
    { label: t.stepper.library, path: '/library', icon: SettingsIcon },
    { label: t.stepper.nesting, path: '/nesting', icon: GridViewIcon },
    { label: t.stepper.summary, path: '/summary', icon: DescriptionIcon },
  ];

  // Find current step index based on path
  const currentStepIndex = steps.findIndex((step) => step.path === location.pathname);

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
            {index < steps.length - 1 && <Connector completed={isCompleted} />}
          </Box>
        );
      })}
    </StepperContainer>
  );
}
