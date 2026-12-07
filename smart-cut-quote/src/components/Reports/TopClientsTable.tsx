/**
 * TopClientsTable - Table of top clients by revenue
 */

import {
  Card, CardContent, Typography, Box,
  Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Avatar, Stack, Chip, Paper, LinearProgress,
} from '@mui/material';
import type { TopClientData } from '../../types/reporting';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n } from '../../i18n';
import { useWebGuestMode } from '../../services/webGuestMode';
import GuestLockedPriceBadge from '../SaaS/GuestLockedPriceBadge';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';

interface Props {
  data: TopClientData[];
}

export default function TopClientsTable({ data }: Props) {
  const { t } = useI18n();
  const rpt = t.reports;
  const guestRestricted = useWebGuestMode() !== 'none';
  const { isMobile } = useResponsiveLayout();

  if (data.length === 0) {
    return (
      <Card elevation={1}>
        <CardContent>
          <Typography variant="h6" gutterBottom>{rpt.topClients}</Typography>
          <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: 200 }}>
            <Typography color="text.secondary">{rpt.noData}</Typography>
          </Box>
        </CardContent>
      </Card>
    );
  }

  const maxRevenue = Math.max(...data.map(c => c.totalRevenue), 1);

  if (isMobile) {
    return (
      <Card elevation={1}>
        <CardContent sx={{ p: 1.5 }}>
          <Typography variant="subtitle1" fontWeight={700} gutterBottom>
            {rpt.topClients}
          </Typography>
          <Stack spacing={1} data-testid="reports-clients-mobile-cards">
            {data.map((c, i) => {
              const convRate = c.totalQuotes > 0 ? (c.acceptedQuotes / c.totalQuotes) * 100 : 0;
              const revPct = Math.min(100, Math.max(0, (c.totalRevenue / maxRevenue) * 100));
              const initials = c.clientName
                .split(' ')
                .map((w) => w[0])
                .join('')
                .toUpperCase()
                .slice(0, 2);

              return (
                <Paper
                  key={c.clientId}
                  variant="outlined"
                  sx={{ p: 1.25, borderRadius: 2, borderColor: '#E2E8F0', bgcolor: '#FFFFFF' }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 0.75 }}>
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0, flex: 1 }}>
                      <Typography variant="caption" fontWeight={800} color={i < 3 ? 'primary' : 'text.secondary'}>
                        #{i + 1}
                      </Typography>
                      <Avatar
                        sx={{
                          width: 28,
                          height: 28,
                          fontSize: 11,
                          bgcolor: i === 0 ? '#ffd700' : i === 1 ? '#c0c0c0' : i === 2 ? '#cd7f32' : '#bdbdbd',
                          color: i < 3 ? '#000' : '#fff',
                          flexShrink: 0,
                        }}
                      >
                        {initials}
                      </Avatar>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" fontWeight={700} noWrap>
                          {c.clientName}
                        </Typography>
                        {c.phone && (
                          <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                            {c.phone}
                          </Typography>
                        )}
                      </Box>
                    </Stack>
                    <Chip
                      label={`${c.acceptedQuotes}/${c.totalQuotes} (${convRate.toFixed(0)}%)`}
                      size="small"
                      color={convRate >= 50 ? 'success' : convRate >= 30 ? 'warning' : 'default'}
                      variant="outlined"
                      sx={{ height: 22, fontSize: '0.7rem', flexShrink: 0 }}
                    />
                  </Box>

                  {!guestRestricted && (
                    <LinearProgress
                      variant="determinate"
                      value={revPct}
                      sx={{ height: 5, borderRadius: 3, mb: 0.75, bgcolor: '#E2E8F0' }}
                    />
                  )}

                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                    <Typography variant="caption" color="text.secondary">
                      {c.lastQuoteDate ? new Date(c.lastQuoteDate).toLocaleDateString('vi-VN') : '—'}
                    </Typography>
                    <Box sx={{ fontWeight: 700, fontSize: '0.84rem' }}>
                      {guestRestricted ? (
                        <GuestLockedPriceBadge compact reason="view_price" />
                      ) : (
                        formatCurrency(c.totalRevenue)
                      )}
                    </Box>
                  </Box>
                </Paper>
              );
            })}
          </Stack>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card elevation={1}>
      <CardContent>
        <Typography variant="h6" gutterBottom>{rpt.topClients}</Typography>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>#</TableCell>
                <TableCell>{rpt.client}</TableCell>
                <TableCell align="center">{rpt.quotes}</TableCell>
                <TableCell align="center">{rpt.accepted}</TableCell>
                <TableCell align="right">{rpt.revenue}</TableCell>
                <TableCell>{rpt.lastQuote}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.map((c, i) => {
                const convRate = c.totalQuotes > 0 ? (c.acceptedQuotes / c.totalQuotes) * 100 : 0;
                const initials = c.clientName
                  .split(' ')
                  .map(w => w[0])
                  .join('')
                  .toUpperCase()
                  .slice(0, 2);

                return (
                  <TableRow key={c.clientId} hover>
                    <TableCell>
                      <Typography variant="body2" fontWeight={i < 3 ? 700 : 400} color={i < 3 ? 'primary' : 'inherit'}>
                        {i + 1}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={1.5} alignItems="center">
                        <Avatar
                          sx={{
                            width: 32, height: 32, fontSize: 13,
                            bgcolor: i === 0 ? '#ffd700' : i === 1 ? '#c0c0c0' : i === 2 ? '#cd7f32' : '#bdbdbd',
                            color: i < 3 ? '#000' : '#fff',
                          }}
                        >
                          {initials}
                        </Avatar>
                        <Box>
                          <Typography variant="body2" fontWeight={600}>{c.clientName}</Typography>
                          {c.phone && (
                            <Typography variant="caption" color="text.secondary">{c.phone}</Typography>
                          )}
                        </Box>
                      </Stack>
                    </TableCell>
                    <TableCell align="center">{c.totalQuotes}</TableCell>
                    <TableCell align="center">
                      <Chip
                        label={`${c.acceptedQuotes} (${convRate.toFixed(0)}%)`}
                        size="small"
                        color={convRate >= 50 ? 'success' : convRate >= 30 ? 'warning' : 'default'}
                        variant="outlined"
                        sx={{ height: 22 }}
                      />
                    </TableCell>
                    <TableCell align="right">
                      {guestRestricted ? (
                        <GuestLockedPriceBadge compact reason="view_price" />
                      ) : (
                        <Stack spacing={0.5}>
                          <Typography variant="body2" fontWeight={600}>
                            {formatCurrency(c.totalRevenue)}
                          </Typography>
                          {/* Revenue bar */}
                          <Box
                            sx={{
                              height: 4, borderRadius: 2, bgcolor: '#e0e0e0',
                              position: 'relative', overflow: 'hidden', width: 100,
                            }}
                          >
                            <Box
                              sx={{
                                position: 'absolute', left: 0, top: 0, bottom: 0,
                                width: `${(c.totalRevenue / maxRevenue) * 100}%`,
                                bgcolor: 'primary.main', borderRadius: 2,
                              }}
                            />
                          </Box>
                        </Stack>
                      )}
                    </TableCell>
                    <TableCell>
                      <Typography variant="caption" color="text.secondary">
                        {c.lastQuoteDate ? new Date(c.lastQuoteDate).toLocaleDateString('vi-VN') : '—'}
                      </Typography>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      </CardContent>
    </Card>
  );
}
