/**
 * Pricing Configuration Tab
 * Configure default markup, tax, and pricing strategy
 */

import { useState, useEffect } from 'react';
import {
  Box,
  Button,
  TextField,
  Typography,
  Alert,
  Snackbar,
  Paper,
  FormControl,
  RadioGroup,
  FormControlLabel,
  Radio,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
} from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';

import { getAppSettings, updateAppSettings, AppSettings } from '../../services/database';
import { getVolumeDiscountTiers, saveVolumeDiscountTiers } from '../../services/database/settingsRepository';
import type { DiscountTier } from '../../services/calculationHelpers';
import { useI18n } from '../../i18n';

export default function PricingTab() {
  const { t } = useI18n();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [discountTiers, setDiscountTiers] = useState<DiscountTier[]>([]);

  useEffect(() => {
    const loadSettings = async () => {
      try {
        setLoading(true);
        const [data, tiers] = await Promise.all([
          getAppSettings(),
          getVolumeDiscountTiers(),
        ]);
        setSettings(data);
        setDiscountTiers(tiers);
      } catch (err: any) {
        setError(err.message || t.settings.failedToLoad);
      } finally {
        setLoading(false);
      }
    };

    loadSettings();
  }, []);

  const handleSave = async () => {
    if (!settings) return;

    try {
      setSaving(true);
      await updateAppSettings(settings);
      await saveVolumeDiscountTiers(discountTiers);
      setSuccess('Settings saved successfully');
    } catch (err: any) {
      setError(err.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleChange = (field: keyof AppSettings) => (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    if (!settings) return;

    const value = e.target.type === 'number' ? parseFloat(e.target.value) : e.target.value;
    setSettings({ ...settings, [field]: value });
  };

  if (loading || !settings) {
    return <Typography>{t.common.loading}</Typography>;
  }

  return (
    <Box>
      <Typography variant="h6" gutterBottom>
        {t.settings.pricingConfiguration}
      </Typography>

      <Box sx={{ display: 'grid', gap: 3, maxWidth: 600 }}>
        {/* Markup Section */}
        <Paper sx={{ p: 2 }}>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>
            {t.settings.defaultMarkup}
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
            <TextField
              label={t.settings.priceMarkupPercent}
              type="number"
              value={settings.default_price_markup}
              onChange={handleChange('default_price_markup')}
              helperText={t.settings.appliedToSubtotal}
            />
            <TextField
              label={t.settings.materialMarkupPercent}
              type="number"
              value={settings.default_material_markup}
              onChange={handleChange('default_material_markup')}
              helperText={t.settings.appliedToMaterial}
            />
          </Box>
        </Paper>

        {/* Tax Section */}
        <Paper sx={{ p: 2 }}>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>
            {t.settings.taxConfiguration}
          </Typography>
          <TextField
            label={t.settings.taxRatePercent}
            type="number"
            value={settings.default_tax_rate}
            onChange={handleChange('default_tax_rate')}
            helperText={t.settings.appliedAfterDiscounts}
            fullWidth
          />
        </Paper>

        {/* Order Settings */}
        <Paper sx={{ p: 2 }}>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>
            {t.settings.orderSettings}
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
            <TextField
              label={t.settings.minimumOrderAmount}
              type="number"
              value={settings.minimum_order_amount}
              onChange={handleChange('minimum_order_amount')}
            />
            <TextField
              label={t.settings.defaultValidityDays}
              type="number"
              value={settings.default_validity_days}
              onChange={handleChange('default_validity_days')}
            />
            <TextField
              label={t.settings.defaultHourlyRate}
              helperText={t.settings.defaultHourlyRateHelper}
              type="number"
              value={settings.default_hourly_rate}
              onChange={handleChange('default_hourly_rate')}
              fullWidth
              size="small"
            />
          </Box>
        </Paper>

        {/* Pricing Strategy */}
        <Paper sx={{ p: 2 }}>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>
            {t.settings.pricingStrategy}
          </Typography>
          <FormControl>
            <RadioGroup
              value={settings.pricing_strategy}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  pricing_strategy: e.target.value as AppSettings['pricing_strategy'],
                })
              }
            >
              <FormControlLabel
                value="hybrid"
                control={<Radio />}
                label={
                  <Box>
                    <Typography variant="body1">{t.settings.hybridRecommended}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {t.settings.hybridDescription}
                    </Typography>
                  </Box>
                }
              />
              <FormControlLabel
                value="sheet_based"
                control={<Radio />}
                label={
                  <Box>
                    <Typography variant="body1">{t.settings.sheetBased}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {t.settings.sheetBasedDescription}
                    </Typography>
                  </Box>
                }
              />
              <FormControlLabel
                value="utilization_based"
                control={<Radio />}
                label={
                  <Box>
                    <Typography variant="body1">{t.settings.utilizationBased}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {t.settings.utilizationBasedDescription}
                    </Typography>
                  </Box>
                }
              />
            </RadioGroup>
          </FormControl>

          {settings.pricing_strategy === 'hybrid' && (
            <Box sx={{ mt: 2, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
              <TextField
                label={t.settings.minUtilizationThreshold}
                type="number"
                value={settings.min_utilization_threshold}
                onChange={handleChange('min_utilization_threshold')}
              />
              <TextField
                label={t.settings.scrapValuePercent}
                type="number"
                value={settings.scrap_value_percent}
                onChange={handleChange('scrap_value_percent')}
              />
            </Box>
          )}
        </Paper>

        {/* Currency Settings */}
        <Paper sx={{ p: 2 }}>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>
            {t.settings.currency}
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
            <TextField
              label={t.settings.currencySymbol}
              value={settings.currency_symbol}
              onChange={handleChange('currency_symbol')}
            />
            <TextField
              label={t.settings.currencyCode}
              value={settings.currency_code}
              onChange={handleChange('currency_code')}
            />
          </Box>
        </Paper>

        {/* Small Hole Surcharge */}
        <Paper sx={{ p: 2 }}>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>
            {t.settings.smallHoleSurchargeSettings}
          </Typography>
          <Typography variant="body2" color="text.secondary" gutterBottom>
            {t.settings.smallHoleSurchargeDesc}
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 2, mt: 1 }}>
            <TextField
              label={t.settings.smallHoleThreshold}
              type="number"
              value={settings.small_hole_threshold}
              onChange={handleChange('small_hole_threshold')}
              helperText={t.settings.smallHoleThresholdHelper}
              inputProps={{ min: 0, step: 1 }}
              size="small"
            />
            <TextField
              label={t.settings.freeSmallHolesCount}
              type="number"
              value={settings.free_small_holes}
              onChange={handleChange('free_small_holes')}
              helperText={t.settings.freeSmallHolesHelper}
              inputProps={{ min: 0, step: 1 }}
              size="small"
            />
            <TextField
              label={t.settings.surchargePerHole}
              type="number"
              value={settings.small_hole_surcharge}
              onChange={handleChange('small_hole_surcharge')}
              helperText={t.settings.surchargePerHoleHelper}
              inputProps={{ min: 0, step: 100 }}
              size="small"
            />
          </Box>
        </Paper>

        {/* Volume Discount Tiers */}
        <Paper sx={{ p: 2 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
            <Typography variant="subtitle1" fontWeight="bold">
              {t.supplementary?.volumeDiscountTiers || 'Volume Discount Tiers'}
            </Typography>
            <IconButton
              size="small"
              color="primary"
              onClick={() => setDiscountTiers([...discountTiers, { minQty: 10, discountPercent: 5 }])}
            >
              <AddIcon />
            </IconButton>
          </Box>
          {discountTiers.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              No discount tiers configured. Click + to add one.
            </Typography>
          ) : (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>{t.supplementary?.minQty || 'Min Qty'}</TableCell>
                  <TableCell>{t.supplementary?.discountPercent || 'Discount %'}</TableCell>
                  <TableCell width={48}></TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {discountTiers.map((tier, idx) => (
                  <TableRow key={idx}>
                    <TableCell>
                      <TextField
                        type="number"
                        size="small"
                        value={tier.minQty}
                        onChange={(e) => {
                          const updated = [...discountTiers];
                          updated[idx] = { ...tier, minQty: parseInt(e.target.value) || 0 };
                          setDiscountTiers(updated);
                        }}
                        inputProps={{ min: 1 }}
                        sx={{ width: 100 }}
                      />
                    </TableCell>
                    <TableCell>
                      <TextField
                        type="number"
                        size="small"
                        value={tier.discountPercent}
                        onChange={(e) => {
                          const updated = [...discountTiers];
                          updated[idx] = { ...tier, discountPercent: parseFloat(e.target.value) || 0 };
                          setDiscountTiers(updated);
                        }}
                        inputProps={{ min: 0, max: 100, step: 0.5 }}
                        sx={{ width: 100 }}
                      />
                    </TableCell>
                    <TableCell>
                      <IconButton
                        size="small"
                        color="error"
                        onClick={() => setDiscountTiers(discountTiers.filter((_, i) => i !== idx))}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Paper>

        {/* Save Button */}
        <Button
          variant="contained"
          size="large"
          startIcon={<SaveIcon />}
          onClick={handleSave}
          disabled={saving}
        >
          {saving ? t.settings.saving : t.settings.saveSettings}
        </Button>
      </Box>

      <Snackbar open={!!error} autoHideDuration={6000} onClose={() => setError(null)}>
        <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>
      </Snackbar>
      <Snackbar open={!!success} autoHideDuration={3000} onClose={() => setSuccess(null)}>
        <Alert severity="success" onClose={() => setSuccess(null)}>{success}</Alert>
      </Snackbar>
    </Box>
  );
}
