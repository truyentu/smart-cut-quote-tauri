/**
 * Status Bar Component
 * Shows current tool, snap status, entity count, selection count, errors, zoom level
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 15.3
 */

import { Box, Typography } from '@mui/material';
import { useEditorStore } from '../../lib/dxf-editor/store';
import { useI18n } from '../../i18n';

export function StatusBar() {
  const { t } = useI18n();

  const toolLabels: Record<string, string> = {
    select: t.editor.select,
    move: t.editor.move,
    drawLine: t.editor.drawLine,
    join: t.editor.join,
    delete: t.editor.deleteTool,
  };
  const entities = useEditorStore((s) => s.entities);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const errors = useEditorStore((s) => s.errors);
  const activeTool = useEditorStore((s) => s.activeTool);
  const settings = useEditorStore((s) => s.settings);
  const camera = useEditorStore((s) => s.camera);
  const currentSnap = useEditorStore((s) => s.currentSnap);

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 2,
        px: 2,
        py: 0.5,
        bgcolor: '#333',
        color: 'white',
        fontSize: '12px',
      }}
    >
      <StatusItem label={t.editor.tool} value={toolLabels[activeTool]} />

      <StatusItem
        label={t.editor.snap}
        value={settings.snapEnabled ? t.editor.on : t.editor.off}
        suffix={currentSnap ? ` (${currentSnap.type})` : ''}
        highlight={settings.snapEnabled}
      />

      <StatusItem label={t.editor.entities} value={entities.size.toString()} />

      <StatusItem label={t.editor.selected} value={selectedIds.size.toString()} />

      <StatusItem
        label={t.editor.errors}
        value={errors.length.toString()}
        highlight={errors.length === 0}
        error={errors.length > 0}
      />

      <StatusItem label={t.editor.zoom} value={`${(camera.zoom * 100).toFixed(0)}%`} />
    </Box>
  );
}

interface StatusItemProps {
  label: string;
  value: string;
  suffix?: string;
  highlight?: boolean;
  error?: boolean;
}

function StatusItem({ label, value, suffix = '', highlight, error }: StatusItemProps) {
  let color = '#4fc3f7'; // Default blue
  if (error) color = '#ff5252';
  else if (highlight) color = '#69f0ae';

  return (
    <Typography component="span" sx={{ fontSize: '12px' }}>
      {label}:{' '}
      <Typography component="span" sx={{ fontWeight: 'bold', color }}>
        {value}
        {suffix}
      </Typography>
    </Typography>
  );
}

export default StatusBar;
