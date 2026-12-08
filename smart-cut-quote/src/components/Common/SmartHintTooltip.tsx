import React from 'react';
import { Box, Tooltip, Typography, type TooltipProps } from '@mui/material';
import { useI18n } from '../../i18n';
import { useQuoteStore } from '../../stores/quoteStore';
import { useUiPreferencesStore } from '../../stores/uiPreferencesStore';
import {
  computeQuoteWorkflowProgress,
  getActionHint,
  resolveWorkflowNavHint,
  type ActionHintId,
  type HintContent,
  type WorkflowNavId,
} from '../../data/workflowHints';

export type SmartHintTone = 'light' | 'dark';

export interface SmartHintTooltipProps {
  /** Static action button hint ID */
  hintId?: ActionHintId;
  /** Context-aware main navigation / workflow step hint ID */
  workflowNavId?: WorkflowNavId;
  /** Optional custom hint override */
  customHint?: HintContent;
  /**
   * Short fallback label kept ONLY when workflow hints are turned OFF in Settings
   * (useful for icon-only buttons or collapsed sidebar rails).
   */
  fallbackTitle?: string;
  /** Wrap child in a <span> so MUI Tooltip works even when the child button is disabled */
  wrapDisabled?: boolean;
  /** Expand wrapper span to fullWidth (for fullWidth MUI buttons with wrapDisabled) */
  fullWidth?: boolean;
  /** Visual surface tone: 'light' (default for Light Studio UI) or 'dark' (for dark Mini CAD chrome) */
  tone?: SmartHintTone;
  placement?: TooltipProps['placement'];
  enterDelay?: number;
  children: React.ReactElement;
}

function splitStepPrefix(title: string): { badge?: string; text: string } {
  const sepIdx = title.indexOf(' · ');
  if (sepIdx > 0 && /^(Bước|Step)\s+\d+\/\d+$/i.test(title.slice(0, sepIdx).trim())) {
    return {
      badge: title.slice(0, sepIdx).trim(),
      text: title.slice(sepIdx + 3).trim(),
    };
  }
  return { text: title };
}

function HintTooltipCard({
  hint,
  hintKey,
  isVi,
  tone,
}: {
  hint: HintContent;
  hintKey: string;
  isVi: boolean;
  tone: SmartHintTone;
}) {
  const isDark = tone === 'dark';
  const { badge, text: cleanTitle } = splitStepPrefix(hint.title);

  return (
    <Box
      data-testid="smart-hint-tooltip-card"
      data-hint-id={hintKey}
      data-tone={tone}
      sx={{ maxWidth: 300 }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
          flexWrap: 'wrap',
          mb: 0.5,
        }}
      >
        {badge && (
          <Box
            component="span"
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              px: 0.75,
              py: 0.15,
              borderRadius: '999px',
              fontSize: '0.66rem',
              fontWeight: 700,
              letterSpacing: '0.02em',
              bgcolor: isDark ? 'rgba(56, 189, 248, 0.16)' : '#EFF6FF',
              color: isDark ? '#7DD3FC' : '#1D4ED8',
              border: isDark ? '1px solid rgba(56, 189, 248, 0.35)' : '1px solid #BFDBFE',
            }}
          >
            {badge}
          </Box>
        )}
        <Typography
          variant="subtitle2"
          sx={{
            fontSize: '0.82rem',
            fontWeight: 700,
            color: isDark ? '#F8FAFC' : '#0F172A',
            lineHeight: 1.35,
          }}
        >
          {cleanTitle}
        </Typography>
      </Box>

      <Typography
        variant="body2"
        sx={{
          fontSize: '0.75rem',
          color: isDark ? '#CBD5E1' : '#475569',
          lineHeight: 1.5,
        }}
      >
        {hint.description}
      </Typography>

      {hint.nextStep && (
        <Box
          data-testid="smart-hint-next-step"
          sx={{
            mt: 0.9,
            px: 1,
            py: 0.7,
            borderRadius: 1,
            border: isDark ? '1px solid rgba(56, 189, 248, 0.25)' : '1px solid #BAE6FD',
            borderLeft: isDark ? '3px solid #38BDF8' : '3px solid #0284C7',
            bgcolor: isDark ? 'rgba(56, 189, 248, 0.12)' : '#F0F9FF',
          }}
        >
          <Typography
            component="div"
            sx={{
              fontSize: '0.67rem',
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: isDark ? '#38BDF8' : '#0369A1',
              mb: 0.25,
            }}
          >
            {isVi ? 'Tiếp theo →' : 'Next step →'}
          </Typography>
          <Typography
            component="div"
            sx={{
              fontSize: '0.74rem',
              fontWeight: 500,
              color: isDark ? '#F1F5F9' : '#0C4A6E',
              lineHeight: 1.45,
            }}
          >
            {hint.nextStep}
          </Typography>
        </Box>
      )}

      <Typography
        component="div"
        sx={{
          mt: 0.85,
          pt: 0.65,
          borderTop: isDark ? '1px solid rgba(148, 163, 184, 0.2)' : '1px solid #F1F5F9',
          fontSize: '0.67rem',
          color: isDark ? '#94A3B8' : '#94A3B8',
        }}
      >
        {isVi ? 'Tắt gợi ý trong Cài đặt → Công ty' : 'Disable in Settings → Company'}
      </Typography>
    </Box>
  );
}

const LIGHT_TOOLTIP_SLOT_PROPS: TooltipProps['slotProps'] = {
  tooltip: {
    sx: {
      bgcolor: '#FFFFFF',
      color: '#0F172A',
      border: '1px solid #CBD5E1',
      boxShadow:
        '0 12px 28px -6px rgba(15, 23, 42, 0.14), 0 4px 10px -2px rgba(15, 23, 42, 0.06)',
      borderRadius: 2,
      maxWidth: 324,
      px: 1.5,
      py: 1.2,
    },
  },
  arrow: {
    sx: {
      color: '#FFFFFF',
      '&::before': {
        border: '1px solid #CBD5E1',
        boxSizing: 'border-box',
      },
    },
  },
  popper: {
    sx: {
      zIndex: 1700,
    },
  },
};

const DARK_TOOLTIP_SLOT_PROPS: TooltipProps['slotProps'] = {
  tooltip: {
    sx: {
      bgcolor: '#1E293B',
      color: '#F8FAFC',
      border: '1px solid #475569',
      boxShadow: '0 10px 24px rgba(0, 0, 0, 0.42)',
      borderRadius: 1.75,
      maxWidth: 320,
      px: 1.35,
      py: 1.05,
    },
  },
  arrow: {
    sx: {
      color: '#1E293B',
      '&::before': {
        border: '1px solid #475569',
        boxSizing: 'border-box',
      },
    },
  },
  popper: {
    sx: {
      zIndex: 1700,
    },
  },
};

function WorkflowNavHintTooltip({
  workflowNavId,
  placement,
  enterDelay,
  wrapDisabled,
  fullWidth,
  tone,
  children,
}: {
  workflowNavId: WorkflowNavId;
  placement: TooltipProps['placement'];
  enterDelay: number;
  wrapDisabled: boolean;
  fullWidth: boolean;
  tone: SmartHintTone;
  children: React.ReactElement;
}) {
  const { language } = useI18n();
  const files = useQuoteStore((s) => s.files);
  const nestingResult = useQuoteStore((s) => s.nestingResult);
  const batchedNestingResults = useQuoteStore((s) => s.batchedNestingResults);
  const materialCostsByType = useQuoteStore((s) => s.materialCostsByType);
  const client = useQuoteStore((s) => s.client);

  const progress = computeQuoteWorkflowProgress({
    files,
    nestingResult,
    batchedNestingResults,
    materialCostsByType,
    client,
  });
  const hint = resolveWorkflowNavHint(workflowNavId, progress, language);
  const target = wrapDisabled ? (
    <span style={{ display: fullWidth ? 'block' : 'inline-flex', width: fullWidth ? '100%' : undefined }}>
      {children}
    </span>
  ) : (
    children
  );

  return (
    <Tooltip
      title={
        <HintTooltipCard
          hint={hint}
          hintKey={workflowNavId}
          isVi={language === 'vi'}
          tone={tone}
        />
      }
      placement={placement}
      arrow
      enterDelay={enterDelay}
      enterNextDelay={250}
      leaveDelay={80}
      disableTouchListener
      slotProps={tone === 'dark' ? DARK_TOOLTIP_SLOT_PROPS : LIGHT_TOOLTIP_SLOT_PROPS}
    >
      {target}
    </Tooltip>
  );
}

export default function SmartHintTooltip({
  hintId,
  workflowNavId,
  customHint,
  fallbackTitle,
  wrapDisabled = false,
  fullWidth = false,
  tone = 'light',
  placement = 'top',
  enterDelay = 450,
  children,
}: SmartHintTooltipProps) {
  const showWorkflowHints = useUiPreferencesStore((s) => s.showWorkflowHints);
  const { language } = useI18n();

  if (!showWorkflowHints) {
    if (!fallbackTitle) {
      return children;
    }
    const target = wrapDisabled ? (
      <span style={{ display: fullWidth ? 'block' : 'inline-flex', width: fullWidth ? '100%' : undefined }}>
        {children}
      </span>
    ) : (
      children
    );
    return (
      <Tooltip
        title={fallbackTitle}
        placement={placement}
        arrow
        enterDelay={300}
        disableTouchListener
        slotProps={{ popper: { sx: { zIndex: 1700 } } }}
      >
        {target}
      </Tooltip>
    );
  }

  if (workflowNavId) {
    return (
      <WorkflowNavHintTooltip
        workflowNavId={workflowNavId}
        placement={placement}
        enterDelay={enterDelay}
        wrapDisabled={wrapDisabled}
        fullWidth={fullWidth}
        tone={tone}
      >
        {children}
      </WorkflowNavHintTooltip>
    );
  }

  const hint = customHint ?? (hintId ? getActionHint(hintId, language) : null);
  if (!hint) {
    return children;
  }

  const target = wrapDisabled ? (
    <span style={{ display: fullWidth ? 'block' : 'inline-flex', width: fullWidth ? '100%' : undefined }}>
      {children}
    </span>
  ) : (
    children
  );

  return (
    <Tooltip
      title={
        <HintTooltipCard
          hint={hint}
          hintKey={hintId ?? 'custom'}
          isVi={language === 'vi'}
          tone={tone}
        />
      }
      placement={placement}
      arrow
      enterDelay={enterDelay}
      enterNextDelay={250}
      leaveDelay={80}
      disableTouchListener
      slotProps={tone === 'dark' ? DARK_TOOLTIP_SLOT_PROPS : LIGHT_TOOLTIP_SLOT_PROPS}
    >
      {target}
    </Tooltip>
  );
}
