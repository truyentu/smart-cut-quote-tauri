/**
 * CuttingTimeChip - displays estimated cutting time for a part
 */
import { Chip, Tooltip } from '@mui/material';
import TimerIcon from '@mui/icons-material/Timer';
import { calculateCuttingTime, formatCuttingTime } from '../../services/calculationHelpers';

interface Props {
  cuttingLengthMm: number;  // total cut length from DXF in mm
  cuttingSpeedMMin: number; // from material settings (m/min)
  pierceCount: number;      // from DXF analysis
  pierceTimeSec: number;    // from material settings
  quantity: number;
}

export default function CuttingTimeChip(props: Props) {
  const timeMin = calculateCuttingTime(
    props.cuttingLengthMm,
    props.cuttingSpeedMMin,
    props.pierceCount,
    props.pierceTimeSec,
    props.quantity
  );

  if (timeMin <= 0) return null;

  const perPcMin = timeMin / props.quantity;

  return (
    <Tooltip title={`${perPcMin.toFixed(1)} min/pc × ${props.quantity}`}>
      <Chip
        icon={<TimerIcon />}
        label={formatCuttingTime(timeMin)}
        size="small"
        variant="outlined"
        sx={{ fontSize: '0.75rem' }}
      />
    </Tooltip>
  );
}
