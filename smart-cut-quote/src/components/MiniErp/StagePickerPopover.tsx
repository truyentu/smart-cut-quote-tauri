/**
 * StagePickerPopover — Explicit 1-click workshop stage selector (no blind +1 cycling!)
 * Allows jumping straight from Laser Cutting -> Ready to Ship on flat laser-only orders.
 */

import { Box, ListItemText, Menu, MenuItem, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import type { WorkshopStage } from '@smart-cut/core/types/reporting';
import { WORKSHOP_STAGES } from '@smart-cut/core/services/miniErpHelpers';
import { useI18n } from '../../i18n';

interface StagePickerPopoverProps {
  anchorEl: HTMLElement | null;
  currentStage: WorkshopStage;
  onClose: () => void;
  onSelect: (stage: WorkshopStage) => void;
}

export default function StagePickerPopover({
  anchorEl,
  currentStage,
  onClose,
  onSelect,
}: StagePickerPopoverProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';

  return (
    <Menu
      anchorEl={anchorEl}
      open={Boolean(anchorEl)}
      onClose={onClose}
      PaperProps={{
        sx: { minWidth: 210, borderRadius: 2, p: 0.5 },
      }}
      data-testid="stage-picker-popover"
    >
      <Box sx={{ px: 1.5, py: 0.75, borderBottom: '1px solid #f1f5f9', mb: 0.5 }}>
        <Typography variant="caption" fontWeight={700} color="text.secondary">
          {isVi ? 'Chọn thẳng trạm hiện tại:' : 'Jump directly to stage:'}
        </Typography>
      </Box>
      {WORKSHOP_STAGES.map((stage) => {
        const isSelected = stage.key === currentStage;
        return (
          <MenuItem
            key={stage.key}
            selected={isSelected}
            onClick={() => {
              onSelect(stage.key);
              onClose();
            }}
            data-testid={`stage-option-${stage.key}`}
            sx={{
              borderRadius: 1.5,
              py: 0.75,
              px: 1.25,
              fontSize: '0.8rem',
              fontWeight: isSelected ? 700 : 500,
              color: isSelected ? stage.textColor : 'text.primary',
              bgcolor: isSelected ? stage.bgColor : undefined,
            }}
          >
            <ListItemText
              primary={isVi ? stage.labelVi : stage.labelEn}
              primaryTypographyProps={{ fontSize: '0.8rem', fontWeight: isSelected ? 700 : 500 }}
            />
            {isSelected && <CheckIcon fontSize="small" sx={{ ml: 1, color: stage.textColor }} />}
          </MenuItem>
        );
      })}
    </Menu>
  );
}
