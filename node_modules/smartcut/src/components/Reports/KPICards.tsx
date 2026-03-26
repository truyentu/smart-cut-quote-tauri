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

interface Props {
  kpis: RevenueKPIs;
}

export default function KPICards({ kpis }: Props) {
  const { t } = useI18n();
  const rpt = t.reports;

  const cards = [
    {
      label: rpt.totalRevenue,
      value: formatCurrency(kpis.totalRevenue),
      trend: kpis.revenueTrend,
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
      value: formatCurrency(kpis.averageOrderValue),
      color: '#00bcd4',
    },
  ];

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 2 }}>
      {cards.map((card, i) => (
        <Card key={i} elevation={1}>
          <CardContent sx={{ py: 2, '&:last-child': { pb: 2 } }}>
            <Typography variant="body2" color="text.secondary" noWrap>
              {card.label}
            </Typography>
            <Typography variant="h5" fontWeight={700} sx={{ color: card.color, mt: 0.5 }}>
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
