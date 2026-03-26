/**
 * DXF Repair Editor - Settings Panel Component
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 10.3
 */

import {
  Box,
  Typography,
  Slider,
  Switch,
  FormControlLabel,
  TextField,
  Paper,
  Accordion,
  AccordionSummary,
  AccordionDetails,
} from '@mui/material';
import { ExpandMore as ExpandIcon } from '@mui/icons-material';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { useI18n } from '../../../i18n';

interface SettingsPanelProps {
  compact?: boolean;
}

export function SettingsPanel({ compact = false }: SettingsPanelProps) {
  const { t } = useI18n();
  const settings = useEditorStore((s) => s.settings);
  const updateSettings = useEditorStore((s) => s.updateSettings);
  const runErrorDetection = useEditorStore((s) => s.runErrorDetection);

  const handleSnapToleranceChange = (_event: Event, value: number | number[]) => {
    updateSettings({ snapTolerance: value as number });
  };

  const handleGridSizeChange = (_event: Event, value: number | number[]) => {
    updateSettings({ gridSize: value as number });
  };

  const handleGapToleranceChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = parseFloat(event.target.value);
    if (!isNaN(value) && value >= 0) {
      updateSettings({ gapTolerance: value });
      // Re-run error detection with new tolerance
      setTimeout(() => runErrorDetection(), 100);
    }
  };

  if (compact) {
    return (
      <Paper sx={{ p: 2 }}>
        <Typography variant="subtitle2" gutterBottom>
          Quick Settings
        </Typography>

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <FormControlLabel
            control={
              <Switch
                size="small"
                checked={settings.snapEnabled}
                onChange={() => updateSettings({ snapEnabled: !settings.snapEnabled })}
              />
            }
            label={<Typography variant="body2">{t.editor.snapToggle}</Typography>}
          />

          <FormControlLabel
            control={
              <Switch
                size="small"
                checked={settings.showGrid}
                onChange={() => updateSettings({ showGrid: !settings.showGrid })}
              />
            }
            label={<Typography variant="body2">{t.editor.gridToggle}</Typography>}
          />

          <FormControlLabel
            control={
              <Switch
                size="small"
                checked={settings.autoDetectErrors}
                onChange={() => updateSettings({ autoDetectErrors: !settings.autoDetectErrors })}
              />
            }
            label={<Typography variant="body2">{t.editor.errors}</Typography>}
          />
        </Box>
      </Paper>
    );
  }

  return (
    <Box>
      {/* Snap Settings */}
      <Accordion defaultExpanded>
        <AccordionSummary expandIcon={<ExpandIcon />}>
          <Typography variant="subtitle2">Snap Settings</Typography>
        </AccordionSummary>
        <AccordionDetails>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <FormControlLabel
              control={
                <Switch
                  checked={settings.snapEnabled}
                  onChange={() => updateSettings({ snapEnabled: !settings.snapEnabled })}
                />
              }
              label="Enable Snap"
            />

            <Box>
              <Typography variant="body2" color="text.secondary" gutterBottom>
                Snap Tolerance: {settings.snapTolerance}px
              </Typography>
              <Slider
                value={settings.snapTolerance}
                onChange={handleSnapToleranceChange}
                min={1}
                max={30}
                step={1}
                marks={[
                  { value: 5, label: '5' },
                  { value: 15, label: '15' },
                  { value: 30, label: '30' },
                ]}
                disabled={!settings.snapEnabled}
              />
            </Box>
          </Box>
        </AccordionDetails>
      </Accordion>

      {/* Grid Settings */}
      <Accordion defaultExpanded>
        <AccordionSummary expandIcon={<ExpandIcon />}>
          <Typography variant="subtitle2">Grid Settings</Typography>
        </AccordionSummary>
        <AccordionDetails>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <FormControlLabel
              control={
                <Switch
                  checked={settings.showGrid}
                  onChange={() => updateSettings({ showGrid: !settings.showGrid })}
                />
              }
              label="Show Grid"
            />

            <Box>
              <Typography variant="body2" color="text.secondary" gutterBottom>
                Grid Size: {settings.gridSize} units
              </Typography>
              <Slider
                value={settings.gridSize}
                onChange={handleGridSizeChange}
                min={1}
                max={100}
                step={1}
                marks={[
                  { value: 1, label: '1' },
                  { value: 10, label: '10' },
                  { value: 50, label: '50' },
                  { value: 100, label: '100' },
                ]}
                disabled={!settings.showGrid}
              />
            </Box>
          </Box>
        </AccordionDetails>
      </Accordion>

      {/* Error Detection Settings */}
      <Accordion defaultExpanded>
        <AccordionSummary expandIcon={<ExpandIcon />}>
          <Typography variant="subtitle2">Error Detection</Typography>
        </AccordionSummary>
        <AccordionDetails>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <FormControlLabel
              control={
                <Switch
                  checked={settings.autoDetectErrors}
                  onChange={() => updateSettings({ autoDetectErrors: !settings.autoDetectErrors })}
                />
              }
              label="Auto-Detect Errors"
            />

            <TextField
              label="Gap Tolerance (mm)"
              type="number"
              size="small"
              value={settings.gapTolerance}
              onChange={handleGapToleranceChange}
              inputProps={{ min: 0, max: 10, step: 0.1 }}
              helperText="Maximum distance between endpoints to be considered a gap"
            />
          </Box>
        </AccordionDetails>
      </Accordion>
    </Box>
  );
}

export default SettingsPanel;
