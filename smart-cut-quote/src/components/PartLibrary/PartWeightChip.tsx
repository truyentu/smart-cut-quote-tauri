/**
 * PartWeightChip - displays calculated weight for a part
 */
import { Chip, Tooltip } from '@mui/material';
import ScaleIcon from '@mui/icons-material/Scale';
import { calculatePartWeight, formatWeight } from '../../services/calculationHelpers';

interface Props {
  areaMm2: number;     // part area from DXF in mm²
  thicknessMm: number;
  densityKgM3: number;
  quantity: number;
}

export default function PartWeightChip({ areaMm2, thicknessMm, densityKgM3, quantity }: Props) {
  const unitWeight = calculatePartWeight(areaMm2, thicknessMm, densityKgM3);
  const totalWeight = unitWeight * quantity;

  if (unitWeight <= 0) return null;

  return (
    <Tooltip title={`${unitWeight.toFixed(3)} kg/pc × ${quantity}`}>
      <Chip
        icon={<ScaleIcon />}
        label={formatWeight(totalWeight)}
        size="small"
        variant="outlined"
        sx={{ fontSize: '0.75rem' }}
      />
    </Tooltip>
  );
}
