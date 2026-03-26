/**
 * VolumeDiscountBadge - shows discount tier when quantity meets threshold
 */
import { Chip, Tooltip } from '@mui/material';
import DiscountIcon from '@mui/icons-material/Discount';
import { applyVolumeDiscount, DiscountTier } from '../../services/calculationHelpers';

interface Props {
  baseUnitPrice: number;
  quantity: number;
  tiers: DiscountTier[];
}

export default function VolumeDiscountBadge({ baseUnitPrice, quantity, tiers }: Props) {
  if (!tiers.length || baseUnitPrice <= 0) return null;

  const result = applyVolumeDiscount(baseUnitPrice, quantity, tiers);

  if (result.discountPercent <= 0) {
    // Show next tier hint
    const sortedTiers = [...tiers].sort((a, b) => a.minQty - b.minQty);
    const nextTier = sortedTiers.find((t) => t.minQty > quantity);
    if (!nextTier) return null;

    return (
      <Tooltip title={`Đặt ${nextTier.minQty}+ để được giảm ${nextTier.discountPercent}%`}>
        <Chip
          icon={<DiscountIcon />}
          label={`${nextTier.minQty}+ → -${nextTier.discountPercent}%`}
          size="small"
          variant="outlined"
          color="default"
          sx={{ fontSize: '0.7rem', opacity: 0.6 }}
        />
      </Tooltip>
    );
  }

  return (
    <Tooltip title={`Giảm giá số lượng: ${result.tierLabel}`}>
      <Chip
        icon={<DiscountIcon />}
        label={`-${result.discountPercent}%`}
        size="small"
        color="success"
        sx={{ fontSize: '0.75rem' }}
      />
    </Tooltip>
  );
}
