/**
 * Tab 3 — Sản lượng Máy, Tôn & Đề xê (Auto Shopfloor Telemetry, Material Stock & Remnants)
 * - Zero-entry banner + Laser Protective Lens & Nozzle Health Meter (h / 100h) + 1-click "+ Nhắc kiểm kính"
 * - 4 Uniform Shopfloor Telemetry KPI Cards (Laser Cut, Press Brake, Nesting %, OTD)
 * - Sheet Consumption + Reusable Remnants (`material_remnants`) + 1-click "+ Nhắc nhập tôn"
 */

import { useState } from 'react';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  LinearProgress,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import type { MiniErpReport, SheetConsumptionRow } from '@smart-cut/core/types/reporting';
import { useI18n } from '../../i18n';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';

interface ProductionTelemetryTabProps {
  report: MiniErpReport;
  onRemindLaserMaintenance: (beamHours: number, cycleHours: number) => Promise<void> | void;
  onRemindRestockMaterial: (row: SheetConsumptionRow) => Promise<void> | void;
}

export default function ProductionTelemetryTab({
  report,
  onRemindLaserMaintenance,
  onRemindRestockMaterial,
}: ProductionTelemetryTabProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const { isMobile } = useResponsiveLayout();
  const [remindedKeys, setRemindedKeys] = useState<Record<string, boolean>>({});
  const [laserReminded, setLaserReminded] = useState(false);

  const { telemetry, sheetConsumption } = report;
  const beamCyclePct = Math.min(
    100,
    Math.round((telemetry.laserBeamHours / Math.max(1, telemetry.laserMaintenanceCycleHours)) * 100),
  );
  const remainingLensHours = Math.max(
    0,
    Math.round(telemetry.laserMaintenanceCycleHours - telemetry.laserBeamHours),
  );

  const handleLaserRemind = async () => {
    await onRemindLaserMaintenance(telemetry.laserBeamHours, telemetry.laserMaintenanceCycleHours);
    setLaserReminded(true);
  };

  const handleRestock = async (row: SheetConsumptionRow) => {
    await onRemindRestockMaterial(row);
    setRemindedKeys((prev) => ({ ...prev, [row.key]: true }));
  };

  return (
    <Stack spacing={isMobile ? 2 : 2.5} data-testid="mini-erp-tab-production">
      {/* Zero-Entry Banner + Laser Protective Lens Health Meter */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: '7fr 5fr' },
          gap: isMobile ? 1.5 : 2,
        }}
      >
        <Paper
          variant="outlined"
          sx={{
            px: 2,
            py: 1.5,
            borderRadius: 2.5,
            bgcolor: 'rgba(22, 163, 74, 0.06)',
            borderColor: 'rgba(22, 163, 74, 0.28)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
          }}
        >
          <Typography variant="caption" fontWeight={800} sx={{ color: '#15803d', fontSize: '0.78rem' }}>
            {isVi
              ? '✨ Tự động cộng 100% từ kết quả Nesting, Báo giá & Kho Đề xê — 0 giây nhập liệu!'
              : '✨ 100% Auto-aggregated from Nesting, Quotes & Remnants — Zero manual entry!'}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ mt: 0.25 }}>
            {isVi
              ? 'Tự động đối chiếu tồn kho tấm nguyên & gợi ý tận dụng phôi dư (đề xê) trước khi xé tấm mới.'
              : 'Automatically reconciles raw sheet stock & highlights reusable offcuts before cutting fresh sheets.'}
          </Typography>
        </Paper>

        <Card
          elevation={0}
          sx={{
            border: '1px solid #dde3ec',
            borderLeft: `3.5px solid ${beamCyclePct >= 80 ? '#d97706' : '#1976d2'}`,
            borderRadius: 2.5,
          }}
          data-testid="laser-maintenance-card"
        >
          <CardContent sx={{ p: 1.5, '&:last-child': { pb: 1.5 } }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 0.75 }}>
              <Typography variant="caption" fontWeight={800} noWrap>
                {isVi ? '🔬 Chu kỳ Kính bảo vệ & Bép Laser' : '🔬 Laser Lens & Nozzle Cycle'}
              </Typography>
              <Button
                size="small"
                variant="outlined"
                onClick={() => void handleLaserRemind()}
                data-testid="remind-laser-maint-btn"
                sx={{ py: 0.15, px: 1, fontSize: '0.68rem', fontWeight: 700, textTransform: 'none', whiteSpace: 'nowrap' }}
              >
                {laserReminded
                  ? isVi
                    ? '✓ Đã nhắc kiểm'
                    : '✓ Reminded'
                  : isVi
                    ? '+ Nhắc kiểm kính'
                    : '+ Pin Check'}
              </Button>
            </Box>
            <LinearProgress
              variant="determinate"
              value={beamCyclePct}
              sx={{
                height: 7,
                borderRadius: 99,
                bgcolor: '#f1f5f9',
                '& .MuiLinearProgress-bar': {
                  borderRadius: 99,
                  bgcolor: beamCyclePct >= 80 ? '#d97706' : '#1976d2',
                },
              }}
            />
            <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.6, fontSize: '0.7rem', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
              <span>
                {isVi ? 'Đã chạy tia: ' : 'Beam-on: '}
                <strong style={{ color: beamCyclePct >= 80 ? '#b45309' : '#0f172a' }}>
                  {telemetry.laserBeamHours.toFixed(1)} / {telemetry.laserMaintenanceCycleHours} {isVi ? 'giờ' : 'h'}
                </strong>
              </span>
              <span>
                {remainingLensHours > 0
                  ? isVi
                    ? `Còn ~${remainingLensHours}h tới kỳ vệ sinh`
                    : `~${remainingLensHours}h until service`
                  : isVi
                    ? '⚠ Đã đến kỳ kiểm kính!'
                    : '⚠ Service due!'}
              </span>
            </Box>
          </CardContent>
        </Card>
      </Box>

      {/* 4 Uniform Shopfloor Telemetry KPI Cards */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: {
            xs: 'repeat(2, minmax(0, 1fr))',
            lg: 'repeat(4, minmax(0, 1fr))',
          },
          gap: isMobile ? 1.25 : 1.75,
        }}
      >
        <Card elevation={0} sx={{ border: '1px solid #dde3ec', borderRadius: 2.5 }}>
          <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.75 } }}>
            <Typography variant="caption" fontWeight={700} color="text.secondary" noWrap sx={{ display: 'block' }}>
              {isVi ? '🔥 Sản lượng Cắt Laser' : '🔥 Laser Cutting Output'}
            </Typography>
            <Typography variant="h6" fontWeight={800} noWrap sx={{ my: 0.4, fontVariantNumeric: 'tabular-nums', fontSize: isMobile ? '1rem' : '1.12rem' }} data-testid="telemetry-laser-meters">
              {Math.round(telemetry.laserCutMeters).toLocaleString('en-US')} {isVi ? 'mét cắt' : 'm'}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: '0.7rem', fontVariantNumeric: 'tabular-nums' }}>
              {telemetry.laserPierceCount.toLocaleString('en-US')} {isVi ? 'lỗ mồi' : 'pierces'} · ~{telemetry.laserBeamHours.toFixed(1)}h
            </Typography>
          </CardContent>
        </Card>

        <Card elevation={0} sx={{ border: '1px solid #dde3ec', borderRadius: 2.5 }}>
          <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.75 } }}>
            <Typography variant="caption" fontWeight={700} color="text.secondary" noWrap sx={{ display: 'block' }}>
              {isVi ? '📐 Sản lượng Chấn CNC' : '📐 CNC Bending Output'}
            </Typography>
            <Typography variant="h6" fontWeight={800} noWrap sx={{ my: 0.4, fontVariantNumeric: 'tabular-nums', fontSize: isMobile ? '1rem' : '1.12rem' }} data-testid="telemetry-bend-strokes">
              {telemetry.bendingStrokes.toLocaleString('en-US')} {isVi ? 'nhát chấn' : 'strokes'}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: '0.7rem', fontVariantNumeric: 'tabular-nums' }}>
              {telemetry.bentPartTypesCount} {isVi ? 'mã chi tiết có chấn' : 'bent part types'}
            </Typography>
          </CardContent>
        </Card>

        <Card elevation={0} sx={{ border: '1px solid #dde3ec', borderRadius: 2.5 }}>
          <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.75 } }}>
            <Typography variant="caption" fontWeight={700} color="text.secondary" noWrap sx={{ display: 'block' }}>
              {isVi ? '🧩 Hiệu suất Nesting TB' : '🧩 Avg Nesting Yield'}
            </Typography>
            <Typography variant="h6" fontWeight={800} noWrap sx={{ my: 0.4, color: '#16a34a', fontVariantNumeric: 'tabular-nums', fontSize: isMobile ? '1rem' : '1.12rem' }}>
              {telemetry.avgNestingUtilizationPct > 0 ? `${telemetry.avgNestingUtilizationPct.toFixed(1)}%` : '—'}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: '0.7rem', fontVariantNumeric: 'tabular-nums' }}>
              {telemetry.avgNestingUtilizationPct > 0
                ? isVi
                  ? `Phế/xương TB: ${telemetry.avgScrapPct.toFixed(1)}%`
                  : `Avg scrap: ${telemetry.avgScrapPct.toFixed(1)}%`
                : isVi
                  ? 'Chưa có dữ liệu xếp tấm'
                  : 'No nesting data yet'}
            </Typography>
          </CardContent>
        </Card>

        <Card elevation={0} sx={{ border: '1px solid #dde3ec', borderRadius: 2.5 }}>
          <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.75 } }}>
            <Typography variant="caption" fontWeight={700} color="text.secondary" noWrap sx={{ display: 'block' }}>
              {isVi ? '🚚 Giao Đúng Hẹn (OTD)' : '🚚 On-Time Delivery'}
            </Typography>
            <Typography variant="h6" fontWeight={800} noWrap sx={{ my: 0.4, color: '#1976d2', fontVariantNumeric: 'tabular-nums', fontSize: isMobile ? '1rem' : '1.12rem' }}>
              {telemetry.otdDeliveredCount > 0 || telemetry.lateOrdersCount > 0
                ? `${telemetry.otdRatePct.toFixed(1)}%`
                : '—'}
            </Typography>
            <Typography
              variant="caption"
              noWrap
              sx={{
                display: 'block',
                fontSize: '0.7rem',
                color: telemetry.lateOrdersCount > 0 ? '#d97706' : 'text.secondary',
              }}
            >
              {telemetry.lateOrdersCount > 0
                ? telemetry.lateOutsourceCount > 0
                  ? isVi
                    ? `${telemetry.lateOrdersCount} đơn trễ (${telemetry.lateOutsourceCount} kẹt sơn ngoài)`
                    : `${telemetry.lateOrdersCount} late (${telemetry.lateOutsourceCount} outsource)`
                  : isVi
                    ? `${telemetry.lateOrdersCount} đơn trễ hạn giao`
                    : `${telemetry.lateOrdersCount} overdue orders`
                : telemetry.otdDeliveredCount > 0
                  ? isVi
                    ? `${telemetry.otdOnTimeCount}/${telemetry.otdDeliveredCount} đơn giao đúng hẹn`
                    : `${telemetry.otdOnTimeCount}/${telemetry.otdDeliveredCount} delivered on time`
                  : isVi
                    ? 'Chưa có đơn theo dõi hạn giao'
                    : 'No tracked deliveries yet'}
            </Typography>
          </CardContent>
        </Card>
      </Box>

      {/* Sheet Metal Consumption + Remnants + 1-Click Restock Reminder */}
      <Card elevation={0} sx={{ border: '1px solid #dde3ec', borderRadius: 2.5, overflow: 'hidden' }}>
        <Box
          sx={{
            px: 2,
            py: 1.5,
            borderBottom: '1px solid #dde3ec',
            bgcolor: '#fafbfc',
          }}
        >
          <Typography variant="subtitle2" fontWeight={800}>
            {isVi
              ? 'Thống kê Tôn Tiêu thụ, Kho Đề xê & Cảnh báo Nhập hàng'
              : 'Sheet Consumption, Reusable Remnants & Stock Alerts'}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {isVi
              ? 'Kết nối thẳng với Kho phôi & Kho đề xê của SmartCut · Bấm "+ Nhắc nhập tôn" khi chạm đáy tồn kho'
              : 'Synced directly with SmartCut Material Stock & Remnants · 1-click restock task reminder'}
          </Typography>
        </Box>

        {sheetConsumption.length === 0 ? (
          <Box sx={{ p: 4, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              {isVi
                ? 'Chưa có sản lượng cắt vật tư trong kỳ đã chọn.'
                : 'No sheet metal consumption recorded in this period.'}
            </Typography>
          </Box>
        ) : isMobile ? (
          <Stack spacing={1.25} sx={{ p: 1.5 }}>
            {sheetConsumption.map((row) => {
              const needsRestock = row.stockStatus === 'critical' || row.stockStatus === 'low';
              return (
                <Paper key={row.key} variant="outlined" sx={{ p: 1.25, borderRadius: 2 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                    <Box>
                      <Typography variant="body2" fontWeight={700}>
                        {row.materialGroup} {row.grade ? `· ${row.grade}` : ''}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {row.sheetSpec}
                      </Typography>
                    </Box>
                    <Typography variant="caption" fontWeight={800} sx={{ whiteSpace: 'nowrap' }}>
                      {row.sheetsUsed} {isVi ? 'tấm' : 'sheets'} · {row.weightKg.toLocaleString('en-US')} kg
                    </Typography>
                  </Box>

                  <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mt: 1 }}>
                    <Chip
                      size="small"
                      label={
                        row.remnantCount > 0
                          ? isVi
                            ? `🧩 ${row.remnantCount} mảnh dư (~${row.remnantAreaM2.toFixed(1)}m²)`
                            : `🧩 ${row.remnantCount} remnants (${row.remnantAreaM2.toFixed(1)}m²)`
                          : isVi
                            ? '🧩 Chưa có đề xê'
                            : '🧩 No remnants'
                      }
                      sx={{ height: 22, fontSize: '0.68rem', bgcolor: '#f1f5f9' }}
                    />
                    {row.stockLeft !== null && (
                      <Chip
                        size="small"
                        label={
                          row.stockStatus === 'critical'
                            ? isVi
                              ? `⚠ Còn ${row.stockLeft} tấm (< ${row.minStock})`
                              : `⚠ ${row.stockLeft} left (< ${row.minStock})`
                            : row.stockStatus === 'low'
                              ? isVi
                                ? `Sắp hết (${row.stockLeft} tấm)`
                                : `Low (${row.stockLeft})`
                              : isVi
                                ? `Kho còn ${row.stockLeft} tấm`
                                : `${row.stockLeft} in stock`
                        }
                        sx={{
                          height: 22,
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          bgcolor:
                            row.stockStatus === 'critical'
                              ? 'rgba(220,38,38,0.11)'
                              : row.stockStatus === 'low'
                                ? 'rgba(217,119,6,0.13)'
                                : 'rgba(22,163,74,0.12)',
                          color:
                            row.stockStatus === 'critical'
                              ? '#dc2626'
                              : row.stockStatus === 'low'
                                ? '#b45309'
                                : '#15803d',
                        }}
                      />
                    )}
                  </Stack>

                  {needsRestock && (
                    <Button
                      size="small"
                      variant="outlined"
                      fullWidth
                      onClick={() => void handleRestock(row)}
                      sx={{ mt: 1, textTransform: 'none', fontWeight: 700, fontSize: '0.74rem' }}
                    >
                      {remindedKeys[row.key]
                        ? isVi
                          ? '✓ Đã đẩy nhắc nhập tôn'
                          : '✓ Restock Pinned'
                        : isVi
                          ? '+ Nhắc nhập tôn lên Dashboard'
                          : '+ Pin Restock Task'}
                    </Button>
                  )}
                </Paper>
              );
            })}
          </Stack>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow sx={{ '& th': { whiteSpace: 'nowrap', fontWeight: 700, color: '#64748b', bgcolor: '#f8fafc', fontSize: '0.75rem' } }}>
                  <TableCell>{isVi ? 'Vật liệu & Quy cách' : 'Material & Spec'}</TableCell>
                  <TableCell align="right">{isVi ? 'Đã cắt' : 'Sheets Cut'}</TableCell>
                  <TableCell align="right">{isVi ? 'Khối lượng' : 'Weight'}</TableCell>
                  <TableCell align="right">{isVi ? 'Nesting TB' : 'Avg Yield'}</TableCell>
                  <TableCell>{isVi ? 'Đề xê tái sử dụng' : 'Reusable Remnants'}</TableCell>
                  <TableCell>{isVi ? 'Tồn kho tấm nguyên' : 'Raw Stock'}</TableCell>
                  <TableCell align="right">{isVi ? 'Hành động' : 'Action'}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {sheetConsumption.map((row) => {
                  const needsRestock = row.stockStatus === 'critical' || row.stockStatus === 'low';
                  return (
                    <TableRow key={row.key} data-testid={`sheet-row-${row.key}`}>
                      <TableCell>
                        <Typography variant="caption" fontWeight={700} sx={{ display: 'block' }}>
                          {row.materialGroup} {row.grade ? `· ${row.grade}` : ''}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.7rem', fontVariantNumeric: 'tabular-nums' }}>
                          {row.sheetSpec}
                        </Typography>
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                        {row.sheetsUsed} {isVi ? 'tấm' : 'sh'}
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                        {row.weightKg.toLocaleString('en-US')} kg
                      </TableCell>
                      <TableCell
                        align="right"
                        sx={{
                          whiteSpace: 'nowrap',
                          fontWeight: 700,
                          fontVariantNumeric: 'tabular-nums',
                          color: row.avgUtilizationPct >= 72 ? '#16a34a' : row.avgUtilizationPct > 0 ? '#d97706' : 'text.secondary',
                        }}
                      >
                        {row.avgUtilizationPct > 0 ? `${row.avgUtilizationPct.toFixed(1)}%` : '—'}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        <Chip
                          size="small"
                          label={
                            row.remnantCount > 0
                              ? isVi
                                ? `🧩 ${row.remnantCount} mảnh dư (~${row.remnantAreaM2.toFixed(1)}m²)`
                                : `🧩 ${row.remnantCount} pcs (~${row.remnantAreaM2.toFixed(1)}m²)`
                              : isVi
                                ? 'Chưa có đề xê'
                                : 'None'
                          }
                          sx={{ height: 22, fontSize: '0.7rem', bgcolor: '#f1f5f9', color: '#334155' }}
                        />
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        {row.stockLeft === null ? (
                          <Typography variant="caption" color="text.disabled">
                            {isVi ? 'Ngoài kho' : 'Untracked'}
                          </Typography>
                        ) : (
                          <Chip
                            size="small"
                            label={
                              row.stockStatus === 'critical'
                                ? isVi
                                  ? `⚠ Còn ${row.stockLeft} tấm (< mức ${row.minStock})`
                                  : `⚠ ${row.stockLeft} left (< ${row.minStock})`
                                : row.stockStatus === 'low'
                                  ? isVi
                                    ? `Sắp chạm đáy (${row.stockLeft} tấm)`
                                    : `Low (${row.stockLeft})`
                                  : isVi
                                    ? `Kho còn ${row.stockLeft} tấm (Đủ)`
                                    : `${row.stockLeft} sheets (OK)`
                            }
                            sx={{
                              height: 22,
                              fontSize: '0.7rem',
                              fontWeight: 700,
                              bgcolor:
                                row.stockStatus === 'critical'
                                  ? 'rgba(220,38,38,0.11)'
                                  : row.stockStatus === 'low'
                                    ? 'rgba(217,119,6,0.13)'
                                    : 'rgba(22,163,74,0.12)',
                              color:
                                row.stockStatus === 'critical'
                                  ? '#dc2626'
                                  : row.stockStatus === 'low'
                                    ? '#b45309'
                                    : '#15803d',
                            }}
                          />
                        )}
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        {needsRestock ? (
                          <Button
                            size="small"
                            variant="outlined"
                            onClick={() => void handleRestock(row)}
                            data-testid={`restock-btn-${row.key}`}
                            sx={{
                              py: 0.25,
                              px: 1,
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              textTransform: 'none',
                              color: remindedKeys[row.key] ? '#16a34a' : undefined,
                            }}
                          >
                            {remindedKeys[row.key]
                              ? isVi
                                ? '✓ Đã nhắc nhập'
                                : '✓ Pinned'
                              : isVi
                                ? '+ Nhắc nhập tôn'
                                : '+ Pin Restock'}
                          </Button>
                        ) : (
                          <Typography variant="caption" color="text.secondary">
                            {isVi ? 'Ổn định' : 'Stable'}
                          </Typography>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>
    </Stack>
  );
}
