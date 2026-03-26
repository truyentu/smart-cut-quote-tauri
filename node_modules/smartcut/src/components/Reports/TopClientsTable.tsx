/**
 * TopClientsTable - Table of top clients by revenue
 */

import {
  Card, CardContent, Typography, Box,
  Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Avatar, Stack, Chip,
} from '@mui/material';
import type { TopClientData } from '../../types/reporting';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n } from '../../i18n';

interface Props {
  data: TopClientData[];
}

export default function TopClientsTable({ data }: Props) {
  const { t } = useI18n();
  const rpt = t.reports;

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
