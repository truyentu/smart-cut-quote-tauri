/**
 * KPICards - Revenue summary cards with trend indicators
 */

import { Box, Card, CardContent, Typography, Stack, Chip } from '@mui/material';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import TrendingDownIcon from '@mui/icons-material/TrendingDown';
import TrendingFlatIcon from '@mui/icons-material/TrendingFlat';
import type { RevenueKPIs } from '../../types/reporting';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n } from '../../i18n';
import { useWebGuestMode } from '../../services/webGuestMode';
import GuestLockedPriceBadge from '../SaaS/GuestLockedPriceBadge';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';

interface Props {
  kpis: RevenueKPIs;
}

export default function KPICards({ kpis }: Props) {
  const { t } = useI18n();
  const rpt = t.reports;
  const guestRestricted = useWebGuestMode() !== 'none';
  const { isMobile } = useResponsiveLayout();

  const cards = [
    {
      label: rpt.totalRevenue,
      value: guestRestricted ? <GuestLockedPriceBadge compact reason="view_price" /> : formatCurrency(kpis.totalRevenue),
      trend: guestRestricted ? undefined : kpis.revenueTrend,
      color: '#2196f3',
    },
    {
      label: rpt.totalQuotes,
      value: String(kpis.totalQuotes),
      subtext: `${kpis.quotesAccepted} ${rpt.accepted}`,
      color: '#9c27b0',
    },
    {
      label: rpt.conversionRate,
      value: `${kpis.conversionRate.toFixed(1)}%`,
      color: kpis.conversionRate >= 50 ? '#4caf50' : kpis.conversionRate >= 30 ? '#ff9800' : '#f44336',
    },
    {
      label: rpt.avgOrderValue,
      value: guestRestricted ? <GuestLockedPriceBadge compact reason="view_price" /> : formatCurrency(kpis.averageOrderValue),
      color: '#00bcd4',
    },
  ];

  return (
    <Box
      data-testid="reports-kpi-grid"
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' },
        gap: isMobile ? 1.25 : 2,
      }}
    >
      {cards.map((card, i) => (
        <Card key={i} elevation={1}>
          <CardContent sx={{ p: isMobile ? 1.25 : 2, '&:last-child': { pb: isMobile ? 1.25 : 2 } }}>
            <Typography variant={isMobile ? 'caption' : 'body2'} color="text.secondary" noWrap sx={{ display: 'block' }}>
              {card.label}
            </Typography>
            <Typography
              variant={isMobile ? 'subtitle1' : 'h5'}
              component="div"
              fontWeight={700}
              sx={{ color: card.color, mt: 0.5, fontSize: isMobile ? '1rem' : undefined, wordBreak: 'break-word' }}
            >
              {card.value}
            </Typography>
            <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mt: 0.5 }}>
              {card.trend !== undefined && <TrendChip trend={card.trend} />}
              {card.subtext && (
                <Typography variant="caption" color="text.secondary">
                  {card.subtext}
                </Typography>
              )}
            </Stack>
          </CardContent>
        </Card>
      ))}
    </Box>
  );
}

function TrendChip({ trend }: { trend: number }) {
  const isUp = trend > 0;
  const isFlat = Math.abs(trend) < 1;
  const icon = isFlat ? <TrendingFlatIcon fontSize="small" /> : isUp ? <TrendingUpIcon fontSize="small" /> : <TrendingDownIcon fontSize="small" />;
  const color: 'success' | 'error' | 'default' = isFlat ? 'default' : isUp ? 'success' : 'error';

  return (
    <Chip
      icon={icon}
      label={`${trend >= 0 ? '+' : ''}${trend.toFixed(1)}%`}
      color={color}
      size="small"
      variant="outlined"
      sx={{ height: 22, '& .MuiChip-label': { px: 0.5, fontSize: '0.7rem' } }}
    />
  );
}
