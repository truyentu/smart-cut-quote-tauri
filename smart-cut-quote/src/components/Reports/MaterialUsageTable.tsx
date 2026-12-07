/**
 * MaterialUsageTable - Bar chart + table of material usage breakdown
 */

import {
  Card, CardContent, Typography, Box,
  Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, LinearProgress, Stack, Paper,
  useTheme,
} from '@mui/material';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import type { MaterialUsageData } from '../../types/reporting';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n } from '../../i18n';
import { useWebGuestMode } from '../../services/webGuestMode';
import GuestLockedPriceBadge from '../SaaS/GuestLockedPriceBadge';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';

interface Props {
  data: MaterialUsageData[];
}

const COLORS = ['#2196f3', '#4caf50', '#ff9800', '#9c27b0', '#00bcd4', '#f44336', '#795548', '#607d8b'];

export default function MaterialUsageTable({ data }: Props) {
  const { t } = useI18n();
  const theme = useTheme();
  const rpt = t.reports;
  const guestRestricted = useWebGuestMode() !== 'none';
  const { isMobile } = useResponsiveLayout();

  if (data.length === 0) {
    return (
      <Card elevation={1}>
        <CardContent>
          <Typography variant="h6" gutterBottom>{rpt.materialUsage}</Typography>
          <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: 200 }}>
            <Typography color="text.secondary">{rpt.noData}</Typography>
          </Box>
        </CardContent>
      </Card>
    );
  }

  const chartData = data.slice(0, 8).map((m, i) => ({
    name: `${m.materialName} ${m.grade} ${m.thickness}mm`,
    cost: m.totalCost,
    fill: COLORS[i % COLORS.length],
  }));

  if (isMobile) {
    return (
      <Card elevation={1}>
        <CardContent sx={{ p: 1.5 }}>
          <Typography variant="subtitle1" fontWeight={700} gutterBottom>
            {rpt.materialUsage}
          </Typography>
          <Stack spacing={1} data-testid="reports-material-mobile-cards">
            {data.map((m, i) => (
              <Paper
                key={i}
                variant="outlined"
                sx={{ p: 1.25, borderRadius: 2, borderColor: '#E2E8F0', bgcolor: '#FFFFFF' }}
              >
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 0.5 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                    <Box
                      sx={{
                        width: 10,
                        height: 10,
                        borderRadius: '50%',
                        bgcolor: COLORS[i % COLORS.length],
                        flexShrink: 0,
                      }}
                    />
                    <Typography variant="body2" fontWeight={700} noWrap>
                      #{i + 1} {m.materialName} {m.grade} {m.thickness}mm
                    </Typography>
                  </Box>
                  <Typography variant="caption" fontWeight={700} color="primary" sx={{ flexShrink: 0 }}>
                    {m.percentage.toFixed(0)}%
                  </Typography>
                </Box>

                <LinearProgress
                  variant="determinate"
                  value={Math.min(100, Math.max(0, m.percentage))}
                  sx={{
                    height: 6,
                    borderRadius: 3,
                    mb: 0.75,
                    bgcolor: '#E2E8F0',
                    '& .MuiLinearProgress-bar': { bgcolor: COLORS[i % COLORS.length] },
                  }}
                />

                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                  <Typography variant="caption" color="text.secondary">
                    {m.sheetCount} {rpt.sheets} • {m.totalArea.toFixed(2)} m²
                  </Typography>
                  <Box sx={{ fontWeight: 700, fontSize: '0.82rem' }}>
                    {guestRestricted ? (
                      <GuestLockedPriceBadge compact reason="view_price" />
                    ) : (
                      formatCurrency(m.totalCost)
                    )}
                  </Box>
                </Box>
              </Paper>
            ))}
          </Stack>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card elevation={1}>
      <CardContent>
        <Typography variant="h6" gutterBottom>{rpt.materialUsage}</Typography>

        {/* Bar chart */}
        {!guestRestricted && (
          <Box sx={{ width: '100%', height: 250, mb: 2 }}>
            <ResponsiveContainer>
              <BarChart data={chartData} layout="vertical" margin={{ left: 100, right: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={theme.palette.divider} />
                <XAxis
                  type="number"
                  tickFormatter={(v: number) => v >= 1000000 ? `${(v / 1000000).toFixed(1)}M` : `${(v / 1000).toFixed(0)}K`}
                  tick={{ fontSize: 11 }}
                />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={100} />
                <Tooltip formatter={(value: number) => formatCurrency(value)} />
                <Bar dataKey="cost" name={rpt.cost}>
                  {chartData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </Box>
        )}

        {/* Detail table */}
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>{rpt.material}</TableCell>
                <TableCell align="right">{rpt.sheets}</TableCell>
                <TableCell align="right">{rpt.area} (m²)</TableCell>
                <TableCell align="right">{rpt.cost}</TableCell>
                <TableCell align="right">{rpt.share}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.map((m, i) => (
                <TableRow key={i}>
                  <TableCell>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Box sx={{ width: 10, height: 10, borderRadius: 1, bgcolor: COLORS[i % COLORS.length] }} />
                      <Typography variant="body2">
                        {m.materialName} {m.grade} {m.thickness}mm
                      </Typography>
                    </Stack>
                  </TableCell>
                  <TableCell align="right">{m.sheetCount}</TableCell>
                  <TableCell align="right">{m.totalArea.toFixed(2)}</TableCell>
                  <TableCell align="right">
                    {guestRestricted ? <GuestLockedPriceBadge compact reason="view_price" /> : formatCurrency(m.totalCost)}
                  </TableCell>
                  <TableCell align="right" sx={{ width: 120 }}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <LinearProgress
                        variant="determinate"
                        value={m.percentage}
                        sx={{ flex: 1, height: 6, borderRadius: 3 }}
                      />
                      <Typography variant="caption" sx={{ minWidth: 32 }}>
                        {m.percentage.toFixed(0)}%
                      </Typography>
                    </Stack>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </CardContent>
    </Card>
  );
}
