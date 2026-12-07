/**
 * RevenueChart - Monthly revenue line/bar chart using Recharts
 */

import { Card, CardContent, Typography, Box, useTheme } from '@mui/material';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import type { MonthlyRevenue } from '../../types/reporting';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n } from '../../i18n';
import { useWebGuestMode } from '../../services/webGuestMode';
import GuestLockedPriceBadge from '../SaaS/GuestLockedPriceBadge';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';

interface Props {
  data: MonthlyRevenue[];
}

export default function RevenueChart({ data }: Props) {
  const { t } = useI18n();
  const theme = useTheme();
  const rpt = t.reports;
  const guestRestricted = useWebGuestMode() !== 'none';
  const { isMobile } = useResponsiveLayout();

  if (guestRestricted) {
    return (
      <Card elevation={1}>
        <CardContent>
          <Typography variant="h6" gutterBottom>{rpt.revenueOverTime}</Typography>
          <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: 220 }}>
            <GuestLockedPriceBadge reason="view_price" />
          </Box>
        </CardContent>
      </Card>
    );
  }

  if (data.length === 0) {
    return (
      <Card elevation={1}>
        <CardContent>
          <Typography variant="h6" gutterBottom>{rpt.revenueOverTime}</Typography>
          <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: 300 }}>
            <Typography color="text.secondary">{rpt.noData}</Typography>
          </Box>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card elevation={1}>
      <CardContent sx={{ p: isMobile ? 1.5 : 2 }}>
        <Typography variant={isMobile ? 'subtitle1' : 'h6'} fontWeight={isMobile ? 700 : undefined} gutterBottom>
          {rpt.revenueOverTime}
        </Typography>
        <Box sx={{ width: '100%', height: isMobile ? 220 : 320 }}>
          <ResponsiveContainer>
            <ComposedChart data={data} margin={isMobile ? { top: 5, right: 4, bottom: 5, left: 0 } : { top: 5, right: 20, bottom: 5, left: 10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={theme.palette.divider} />
              <XAxis
                dataKey="monthLabel"
                tick={{ fontSize: 12 }}
                stroke={theme.palette.text.secondary}
              />
              <YAxis
                yAxisId="revenue"
                orientation="left"
                tickFormatter={(v: number) => v >= 1000000 ? `${(v / 1000000).toFixed(1)}M` : `${(v / 1000).toFixed(0)}K`}
                tick={{ fontSize: 12 }}
                stroke={theme.palette.text.secondary}
              />
              <YAxis
                yAxisId="count"
                orientation="right"
                tick={{ fontSize: 12 }}
                stroke={theme.palette.text.secondary}
              />
              <Tooltip
                formatter={(value: number, name: string) => {
                  if (name === rpt.revenue) return formatCurrency(value);
                  return value;
                }}
                contentStyle={{
                  backgroundColor: theme.palette.background.paper,
                  border: `1px solid ${theme.palette.divider}`,
                  borderRadius: 8,
                }}
              />
              <Legend />
              <Bar
                yAxisId="revenue"
                dataKey="revenue"
                name={rpt.revenue}
                fill="#2196f3"
                radius={[4, 4, 0, 0]}
                barSize={40}
              />
              <Line
                yAxisId="count"
                type="monotone"
                dataKey="acceptedCount"
                name={rpt.acceptedQuotes}
                stroke="#4caf50"
                strokeWidth={2}
                dot={{ r: 4 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </Box>
      </CardContent>
    </Card>
  );
}
