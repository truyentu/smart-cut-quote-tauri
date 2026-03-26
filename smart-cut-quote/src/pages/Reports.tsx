/**
 * Reports Page - Business analytics dashboard
 */

import { useState, useEffect, useCallback } from 'react';
import {
  Box, Typography, Stack, Button, CircularProgress, Alert,
} from '@mui/material';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import RefreshIcon from '@mui/icons-material/Refresh';
import DateRangeFilter, { buildDateRange } from '../components/Reports/DateRangeFilter';
import KPICards from '../components/Reports/KPICards';
import RevenueChart from '../components/Reports/RevenueChart';
import QuoteStatusChart from '../components/Reports/QuoteStatusChart';
import MaterialUsageTable from '../components/Reports/MaterialUsageTable';
import TopClientsTable from '../components/Reports/TopClientsTable';
import { getBusinessReport } from '../services/database';
import { exportBusinessReportToExcel } from '../services/excelExportService';
import type { BusinessReport, DateRange } from '../types/reporting';
import { useI18n } from '../i18n';

export default function Reports() {
  const { t } = useI18n();
  const rpt = t.reports;

  const [dateRange, setDateRange] = useState<DateRange>(() => buildDateRange('this_month'));
  const [report, setReport] = useState<BusinessReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async (range: DateRange) => {
    setLoading(true);
    setError(null);
    try {
      const data = await getBusinessReport(range);
      setReport(data);
    } catch (err) {
      console.error('Failed to load report:', err);
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReport(dateRange);
  }, [dateRange, loadReport]);

  const handleDateRangeChange = useCallback((range: DateRange) => {
    setDateRange(range);
  }, []);

  const handleExport = useCallback(async () => {
    if (!report) return;
    try {
      await exportBusinessReportToExcel(report);
    } catch (err) {
      console.error('Export failed:', err);
    }
  }, [report]);

  return (
    <Box sx={{ p: 3, maxWidth: 1400, mx: 'auto' }}>
      {/* Header */}
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Typography variant="h4" fontWeight={700}>
          {rpt.title}
        </Typography>
        <Stack direction="row" spacing={1}>
          <Button
            variant="outlined"
            startIcon={<RefreshIcon />}
            onClick={() => loadReport(dateRange)}
            disabled={loading}
            size="small"
          >
            {rpt.refresh}
          </Button>
          <Button
            variant="contained"
            startIcon={<FileDownloadIcon />}
            onClick={handleExport}
            disabled={!report || loading}
            size="small"
          >
            {rpt.exportExcel}
          </Button>
        </Stack>
      </Stack>

      {/* Date range filter */}
      <Box sx={{ mb: 3 }}>
        <DateRangeFilter value={dateRange} onChange={handleDateRangeChange} />
      </Box>

      {/* Error state */}
      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {/* Loading state */}
      {loading && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress />
        </Box>
      )}

      {/* Report content */}
      {!loading && report && (
        <Stack spacing={3}>
          {/* KPI Cards */}
          <KPICards kpis={report.kpis} />

          {/* Charts row */}
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '3fr 2fr' }, gap: 3 }}>
            <RevenueChart data={report.monthlyRevenue} />
            <QuoteStatusChart data={report.quoteBreakdown} />
          </Box>

          {/* Material & Clients row */}
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 3 }}>
            <MaterialUsageTable data={report.materialUsage} />
            <TopClientsTable data={report.topClients} />
          </Box>
        </Stack>
      )}

      {/* Empty state */}
      {!loading && !error && report && report.kpis.totalQuotes === 0 && (
        <Box sx={{ textAlign: 'center', py: 8 }}>
          <Typography variant="h6" color="text.secondary">{rpt.noData}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            {rpt.noDataHint}
          </Typography>
        </Box>
      )}
    </Box>
  );
}
