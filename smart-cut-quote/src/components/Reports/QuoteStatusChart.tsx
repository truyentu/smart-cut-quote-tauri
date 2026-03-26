/**
 * QuoteStatusChart - Pie/Donut chart for quote status distribution
 */

import { Card, CardContent, Typography, Box, Stack, useTheme } from '@mui/material';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from 'recharts';
import type { QuoteStatusBreakdown } from '../../types/reporting';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n } from '../../i18n';

interface Props {
  data: QuoteStatusBreakdown[];
}

const STATUS_COLORS: Record<string, string> = {
  draft: '#9e9e9e',
  sent: '#2196f3',
  accepted: '#4caf50',
  rejected: '#f44336',
  expired: '#ff9800',
};

export default function QuoteStatusChart({ data }: Props) {
  const { t } = useI18n();
  const theme = useTheme();
  const rpt = t.reports;

  if (data.length === 0) {
    return (
      <Card elevation={1}>
        <CardContent>
          <Typography variant="h6" gutterBottom>{rpt.quotesByStatus}</Typography>
          <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: 300 }}>
            <Typography color="text.secondary">{rpt.noData}</Typography>
          </Box>
        </CardContent>
      </Card>
    );
  }

  const chartData = data.map(d => ({
    ...d,
    name: statusLabel(d.status, rpt),
    fill: STATUS_COLORS[d.status] || '#757575',
  }));

  return (
    <Card elevation={1}>
      <CardContent>
        <Typography variant="h6" gutterBottom>{rpt.quotesByStatus}</Typography>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems="center">
          <Box sx={{ width: 280, height: 280 }}>
            <ResponsiveContainer>
              <PieChart>
                <Pie
                  data={chartData}
                  dataKey="count"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={110}
                  paddingAngle={2}
                  label={({ name, percent }: any) => `${name} ${(percent * 100).toFixed(0)}%`}
                  labelLine={false}
                >
                  {chartData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.fill} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value: number, name: string, props: any) => [
                    `${value} (${formatCurrency(props.payload.totalValue)})`,
                    name,
                  ]}
                  contentStyle={{
                    backgroundColor: theme.palette.background.paper,
                    border: `1px solid ${theme.palette.divider}`,
                    borderRadius: 8,
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </Box>

          {/* Summary list */}
          <Stack spacing={1} sx={{ flex: 1, minWidth: 200 }}>
            {chartData.map((d, i) => (
              <Stack key={i} direction="row" justifyContent="space-between" alignItems="center">
                <Stack direction="row" spacing={1} alignItems="center">
                  <Box sx={{ width: 12, height: 12, borderRadius: '50%', bgcolor: d.fill }} />
                  <Typography variant="body2">{d.name}</Typography>
                </Stack>
                <Typography variant="body2" fontWeight={600}>{d.count}</Typography>
              </Stack>
            ))}
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  );
}

function statusLabel(status: string, rpt: any): string {
  const map: Record<string, string> = {
    draft: rpt.statusDraft || 'Draft',
    sent: rpt.statusSent || 'Sent',
    accepted: rpt.statusAccepted || 'Accepted',
    rejected: rpt.statusRejected || 'Rejected',
    expired: rpt.statusExpired || 'Expired',
  };
  return map[status] || status;
}
