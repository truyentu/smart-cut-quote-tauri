/**
 * Summary Page - Final step in workflow
 * Left: Quote Details (client info, cost breakdown)
 * Right: Parts table with thumbnails
 * Save button exports PDF directly
 */

import { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  Button,
  Alert,
  CircularProgress,
  Card,
  CardContent,
  Divider,
  Grid,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  TextField,
  Snackbar,
  Switch,
  FormControlLabel,
} from '@mui/material';
import { useNavigate } from 'react-router-dom';
import SaveIcon from '@mui/icons-material/Save';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import MonetizationOnIcon from '@mui/icons-material/MonetizationOn';
import { useQuoteStore } from '../stores/quoteStore';
import { generateAndSavePdf } from '../services/pdfService';
import { getAppSettings, updateAppSettings } from '../services/database';
import { QuoteSummary } from '../types/quote';
import DxfThumbnail from '../components/Viewer/DxfThumbnail';
import PartThumbnail from '../components/Viewer/PartThumbnail';
import { formatCurrency } from '../lib/formatCurrency';
import EditCostPanel from '../components/EditCost/EditCostPanel';
import QuoteRevisionHistory from '../components/Summary/QuoteRevisionHistory';
import { useI18n } from '../i18n';

export default function Summary() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const files = useQuoteStore((state) => state.files);
  const materialCostsByType = useQuoteStore((state) => state.materialCostsByType);
  const client = useQuoteStore((state) => state.client);
  const currentQuoteId = useQuoteStore((state) => state.currentQuoteId);
  const currentQuoteNumber = useQuoteStore((state) => state.currentQuoteNumber);
  const saveCurrentQuote = useQuoteStore((state) => state.saveCurrentQuote);
  const updateCurrentQuote = useQuoteStore((state) => state.updateCurrentQuote);
  const setSummary = useQuoteStore((state) => state.setSummary);

  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Settings from database
  const [taxRate, setTaxRate] = useState(10);
  const [shipping, setShipping] = useState(0);
  const [notes, setNotes] = useState('');
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [calculatingCosts, setCalculatingCosts] = useState(false);
  const [summary, setSummaryState] = useState<QuoteSummary | null>(null);
  const [summaryMaterialMarkup, setSummaryMaterialMarkup] = useState(0); // Additional markup for sales adjustment
  const [defaultMaterialMarkup, setDefaultMaterialMarkup] = useState(0); // From settings
  const [showEditCost, setShowEditCost] = useState(false);
  const [showFabInQuote, setShowFabInQuote] = useState(true);

  // Load tax rate and default material markup from database settings
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const settings = await getAppSettings();
        setTaxRate(settings.default_tax_rate);
        setDefaultMaterialMarkup(settings.default_material_markup);
        setShowFabInQuote(settings.show_fabrication_in_quote);
        setSettingsLoaded(true);
      } catch (err) {
        console.error('Failed to load settings:', err);
        setSettingsLoaded(true);
      }
    };
    loadSettings();
  }, []);

  // Calculate costs when component mounts or files change
  useEffect(() => {
    const calculateCosts = () => {
      if (files.length === 0 || !settingsLoaded) return;

      setCalculatingCosts(true);
      try {
        // ✅ NEW: Calculate fabrication costs from files
        const totalFabricationCost = files.reduce((sum, f) => sum + (f.totalFabricationCost || 0), 0);

        // ✅ NEW: Recalculate material costs with ADDITIVE markup
        // Total Markup = default_material_markup + summaryMaterialMarkup
        // Example: 10% (settings) + 5% (summary) = 115% (100% + 10% + 5%)
        const totalMarkupPercent = defaultMaterialMarkup + summaryMaterialMarkup;
        const totalMarkupMultiplier = 1 + totalMarkupPercent / 100;

        // Recalculate each material cost with the new total markup
        const adjustedMaterialCostsByType = materialCostsByType.map((material) => {
          // Get the base cost (without markup) by dividing by the original markup
          const originalMarkupMultiplier = 1 + defaultMaterialMarkup / 100;
          const baseCost = material.totalCost / originalMarkupMultiplier;

          // Apply the new total markup
          const newTotalCost = baseCost * totalMarkupMultiplier;
          const newCostPerM2 = newTotalCost / material.area;

          return {
            ...material,
            totalCost: Math.round(newTotalCost * 100) / 100,
            costPerM2: Math.round(newCostPerM2 * 100) / 100,
          };
        });

        const totalMaterialCost = adjustedMaterialCostsByType.reduce((sum, m) => sum + m.totalCost, 0);

        // Add shipping to the subtotal
        const subtotalWithShipping = totalFabricationCost + totalMaterialCost + shipping;
        const taxWithShipping = subtotalWithShipping * (taxRate / 100);
        const totalWithShipping = subtotalWithShipping + taxWithShipping;

        const summaryData: QuoteSummary = {
          totalFabricationCost: Math.round(totalFabricationCost * 100) / 100,
          materialCostsByType: adjustedMaterialCostsByType,
          totalMaterialCost: Math.round(totalMaterialCost * 100) / 100,
          shipping: Math.round(shipping * 100) / 100,
          subtotal: Math.round(subtotalWithShipping * 100) / 100,
          tax: Math.round(taxWithShipping * 100) / 100,
          total: Math.round(totalWithShipping * 100) / 100,
        };

        setSummaryState(summaryData);
        setSummary(summaryData);

        console.log('✅ Costs aggregated with markup:', {
          defaultMarkup: defaultMaterialMarkup,
          summaryMarkup: summaryMaterialMarkup,
          totalMarkup: totalMarkupPercent,
          summaryData
        });
      } catch (err) {
        console.error('Failed to calculate costs:', err);
        setError('Failed to calculate costs. Please ensure all parts have prices calculated.');
      } finally {
        setCalculatingCosts(false);
      }
    };

    calculateCosts();
  }, [files, materialCostsByType, settingsLoaded, shipping, taxRate, summaryMaterialMarkup, defaultMaterialMarkup, setSummary]);

  // Save quote and generate PDF
  const handleSave = async () => {
    if (!summary) {
      setError('Missing required data for export');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      setSuccess(false);

      // Save or update quote to database first
      if (client) {
        if (currentQuoteId) {
          // Update existing quote
          await updateCurrentQuote({ notes });
          console.log('Quote updated:', currentQuoteNumber);
          setSaveSuccess(true);
        } else {
          // Create new quote
          const savedQuote = await saveCurrentQuote(notes);
          console.log('Quote saved:', savedQuote.quoteNumber);
          setSaveSuccess(true);
        }
      }

      // Generate and export PDF
      const result = await generateAndSavePdf({
        files,
        summary,
        quoteNumber: currentQuoteNumber || undefined,
        client: client || undefined,
        notes,
      });

      if (result) {
        setSuccess(true);
      } else {
        // User cancelled the save dialog
        setError('PDF export was cancelled');
      }
    } catch (err: any) {
      console.error('Failed to save and export:', err);
      setError(err.message || 'Failed to save and export PDF');
    } finally {
      setLoading(false);
    }
  };

  const handleBack = () => {
    navigate('/nesting');
  };

  const handleFabToggle = async (checked: boolean) => {
    setShowFabInQuote(checked);
    await updateAppSettings({ show_fabrication_in_quote: checked });
  };

  const getProportionalMaterialCost = (file: any, totalFabCost: number, totalMatCost: number) => {
    if (totalFabCost === 0) return 0;
    const ratio = (file.totalFabricationCost || 0) / totalFabCost;
    return totalMatCost * ratio;
  };

  // Show loading state while settings are being loaded or costs are calculating
  if (!settingsLoaded || calculatingCosts) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
        <CircularProgress />
        <Typography sx={{ ml: 2 }}>
          {!settingsLoaded ? 'Loading settings...' : 'Calculating costs...'}
        </Typography>
      </Box>
    );
  }

  // Validation: Check if we have files
  if (files.length === 0) {
    return (
      <Box>
        <Typography variant="h4" gutterBottom>
          {t.summary.title}
        </Typography>
        <Alert severity="warning" sx={{ mt: 2 }}>
          No parts in the quote. Please add parts from the Upload page.
        </Alert>
        <Box sx={{ mt: 2 }}>
          <Button variant="outlined" startIcon={<ArrowBackIcon />} onClick={() => navigate('/upload')}>
            {t.common.back}
          </Button>
        </Box>
      </Box>
    );
  }

  // Validation: Check if summary exists
  if (!summary) {
    return (
      <Box>
        <Typography variant="h4" gutterBottom>
          {t.summary.title}
        </Typography>
        <Alert severity="error" sx={{ mt: 2 }}>
          Unable to calculate costs. Please ensure all parts have materials and machines assigned.
        </Alert>
        <Box sx={{ mt: 2 }}>
          <Button variant="outlined" startIcon={<ArrowBackIcon />} onClick={() => navigate('/library')}>
            {t.common.back}
          </Button>
        </Box>
      </Box>
    );
  }

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2 }}>
        <Typography variant="h4">
          {t.summary.title}
        </Typography>
        {currentQuoteId && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Alert severity="info" sx={{ py: 0 }}>
              Editing Quote {currentQuoteNumber}
            </Alert>
            <QuoteRevisionHistory quoteId={currentQuoteId} currentRevision={1} />
          </Box>
        )}
      </Box>

      <Grid container spacing={3} sx={{ flexGrow: 1 }}>
        {/* Left: Quote Details */}
        <Grid size={{ xs: 12, md: 4 }}>
          <Card sx={{ height: '100%' }}>
            <CardContent>
              <Typography variant="h6" gutterBottom>
                {t.summary.quoteDetails}
              </Typography>

              {/* Quote Info */}
              <Box sx={{ mt: 2 }}>
                {currentQuoteNumber && (
                  <Typography variant="body2" gutterBottom>
                    Quote #: <strong>{currentQuoteNumber}</strong>
                  </Typography>
                )}
                <Typography variant="body2" gutterBottom>
                  Date: {new Date().toLocaleDateString()}
                </Typography>
                <Typography variant="body2" gutterBottom>
                  Client: <strong>{client?.name || 'CASH SALES'}</strong>
                </Typography>
                {client?.phone && (
                  <Typography variant="body2" gutterBottom>
                    Phone: {client.phone}
                  </Typography>
                )}
              </Box>

              <Divider sx={{ my: 2 }} />

              {/* Cost Breakdown - NEW STRUCTURE */}
              <Typography variant="subtitle2" gutterBottom fontWeight="bold">
                {t.summary.fabricationCost}
              </Typography>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 2 }}>
                <Typography variant="body2">{t.summary.totalFabrication}</Typography>
                <Typography variant="body2" fontWeight="bold">{formatCurrency(summary.totalFabricationCost)}</Typography>
              </Box>

              <Typography variant="subtitle2" gutterBottom fontWeight="bold">
                {t.summary.materialCost}
              </Typography>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, mb: 1 }}>
                {summary.materialCostsByType.map((material, idx) => (
                  <Box key={idx} sx={{ display: 'flex', justifyContent: 'space-between', pl: 1 }}>
                    <Typography variant="body2" color="text.secondary">
                      {material.materialGroup} {material.grade} ({material.thickness}mm) - {material.area.toFixed(2)}m²
                    </Typography>
                    <Typography variant="body2">{formatCurrency(material.totalCost)}</Typography>
                  </Box>
                ))}
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                <Typography variant="body2">{t.summary.totalMaterial}</Typography>
                <Typography variant="body2" fontWeight="bold">{formatCurrency(summary.totalMaterialCost)}</Typography>
              </Box>

              {/* Material Markup Adjustment */}
              <Box sx={{ mt: 2, mb: 2, p: 1.5, bgcolor: 'action.hover', borderRadius: 1 }}>
                <Typography variant="caption" color="text.secondary" gutterBottom display="block">
                  {t.summary.materialMarkup}: {defaultMaterialMarkup}% (settings) + {summaryMaterialMarkup}% (adjustment) = {defaultMaterialMarkup + summaryMaterialMarkup}%
                </Typography>
                <TextField
                  fullWidth
                  size="small"
                  type="number"
                  label={`${t.summary.materialMarkup} (%)`}
                  value={summaryMaterialMarkup}
                  onChange={(e) => setSummaryMaterialMarkup(Number(e.target.value))}
                  slotProps={{ htmlInput: { min: 0, step: 1 } }}
                  helperText="Add extra markup before sending quote"
                />
              </Box>

              {/* Fabrication visibility toggle */}
              <FormControlLabel
                control={
                  <Switch
                    checked={showFabInQuote}
                    onChange={(e) => handleFabToggle(e.target.checked)}
                    size="small"
                  />
                }
                label={t.summary.showFabricationInQuote}
              />

              <Divider sx={{ my: 2 }} />

              {/* Shipping */}
              <Box sx={{ mb: 2 }}>
                <TextField
                  fullWidth
                  size="small"
                  label={t.summary.shipping}
                  type="number"
                  value={shipping}
                  onChange={(e) => setShipping(Number(e.target.value))}
                  helperText="Enter shipping cost"
                />
              </Box>

              {/* Subtotal, Tax, Total */}
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2">{t.summary.subtotal}:</Typography>
                  <Typography variant="body2">{formatCurrency(summary.subtotal)}</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2">{t.summary.tax} ({taxRate}%):</Typography>
                  <Typography variant="body2">{formatCurrency(summary.tax)}</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 1 }}>
                  <Typography variant="h6">{t.summary.grandTotal}:</Typography>
                  <Typography variant="h6" color="primary">
                    {formatCurrency(summary.total)}
                  </Typography>
                </Box>
              </Box>

              <Divider sx={{ my: 2 }} />

              {/* Notes */}
              <TextField
                fullWidth
                multiline
                rows={3}
                size="small"
                label="Notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Additional notes for the quote..."
              />

              <Divider sx={{ my: 2 }} />

              {/* Edit Cost Button */}
              <Button
                variant="outlined"
                size="large"
                fullWidth
                startIcon={<MonetizationOnIcon />}
                onClick={() => setShowEditCost(true)}
                sx={{ mb: 1 }}
              >
                {t.summary.editCostBreakdown}
              </Button>

              {/* Save Button */}
              <Button
                variant="contained"
                size="large"
                fullWidth
                startIcon={loading ? <CircularProgress size={20} color="inherit" /> : <SaveIcon />}
                onClick={handleSave}
                disabled={loading}
                color="primary"
              >
                {loading
                  ? (currentQuoteId ? 'Updating...' : 'Saving...')
                  : (currentQuoteId ? 'Update & Export PDF' : 'Save & Export PDF')
                }
              </Button>

              {success && (
                <Alert severity="success" icon={<CheckCircleIcon />} sx={{ mt: 2 }}>
                  {currentQuoteId ? 'Quote updated and PDF exported!' : 'Quote saved and PDF exported!'}
                </Alert>
              )}

              {error && (
                <Alert severity="error" sx={{ mt: 2 }}>
                  {error}
                </Alert>
              )}
            </CardContent>
          </Card>
        </Grid>

        {/* Right: Parts Table */}
        <Grid size={{ xs: 12, md: 8 }}>
          <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
            <CardContent sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
              <Typography variant="h6" gutterBottom>
                {t.summary.parts} ({files.length})
              </Typography>

              <TableContainer component={Paper} variant="outlined" sx={{ flexGrow: 1 }}>
                <Table size="small" stickyHeader>
                  <TableHead>
                    <TableRow>
                      <TableCell width={80}>Preview</TableCell>
                      <TableCell>Name</TableCell>
                      <TableCell align="center">Qty</TableCell>
                      <TableCell>Material</TableCell>
                      {showFabInQuote ? (
                        <>
                          <TableCell align="right">Unit Fab</TableCell>
                          <TableCell align="right">Total Fab</TableCell>
                        </>
                      ) : (
                        <>
                          <TableCell align="right">{t.summary.unitPrice}</TableCell>
                          <TableCell align="right">{t.summary.combinedPrice}</TableCell>
                        </>
                      )}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {files.map((file) => (
                      <TableRow key={file.id} hover>
                        <TableCell>
                          <Box
                            sx={{
                              width: 60,
                              height: 60,
                              border: '1px solid #eee',
                              borderRadius: 1,
                              overflow: 'hidden',
                            }}
                          >
                            {file.isFromMultiPart && file.partPolygon ? (
                              <PartThumbnail
                                exterior={file.partPolygon.exterior}
                                holes={file.partPolygon.holes}
                                internalLines={file.partPolygon.internalLines}
                                boundingBox={file.partPolygon.boundingBox}
                                size={60}
                              />
                            ) : (
                              <DxfThumbnail filePath={file.path} size={60} version={file.editVersion} />
                            )}
                          </Box>
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2" fontWeight="medium">
                            {file.name}
                          </Typography>
                          {file.metadata?.dimensions && (
                            <Typography variant="caption" color="text.secondary">
                              {file.metadata.dimensions.width.toFixed(1)} x{' '}
                              {file.metadata.dimensions.height.toFixed(1)} mm
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell align="center">{file.quantity}</TableCell>
                        <TableCell>
                          <Typography variant="body2">
                            {file.materialGroup || 'N/A'}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {file.materialThickness ? `${file.materialThickness}mm` : ''}
                          </Typography>
                        </TableCell>
                        {showFabInQuote ? (
                          <>
                            <TableCell align="right">
                              {formatCurrency(file.unitFabricationCost || 0)}
                            </TableCell>
                            <TableCell align="right">
                              <Typography fontWeight="medium">
                                {formatCurrency(file.totalFabricationCost || 0)}
                              </Typography>
                            </TableCell>
                          </>
                        ) : (
                          <>
                            <TableCell align="right">
                              {formatCurrency(
                                ((file.totalFabricationCost || 0) + getProportionalMaterialCost(file, summary.totalFabricationCost, summary.totalMaterialCost)) / file.quantity
                              )}
                            </TableCell>
                            <TableCell align="right">
                              <Typography fontWeight="medium">
                                {formatCurrency(
                                  (file.totalFabricationCost || 0) + getProportionalMaterialCost(file, summary.totalFabricationCost, summary.totalMaterialCost)
                                )}
                              </Typography>
                            </TableCell>
                          </>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>

              {/* Summary row */}
              <Box sx={{ mt: 2, display: 'flex', justifyContent: 'flex-end', gap: 4 }}>
                <Typography variant="body1">
                  {t.summary.totalQuantity}: <strong>{files.reduce((sum, f) => sum + f.quantity, 0)}</strong>
                </Typography>
                <Typography variant="body1" color="primary">
                  {t.summary.totalFabrication} <strong>{formatCurrency(files.reduce((sum, f) => sum + (f.totalFabricationCost || 0), 0))}</strong>
                </Typography>
              </Box>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Navigation button */}
      <Box sx={{ display: 'flex', justifyContent: 'flex-start', mt: 3, pb: 2 }}>
        <Button variant="outlined" startIcon={<ArrowBackIcon />} onClick={handleBack}>
          {t.common.back}
        </Button>
      </Box>

      {/* Save success snackbar */}
      <Snackbar
        open={saveSuccess}
        autoHideDuration={3000}
        onClose={() => setSaveSuccess(false)}
        message={`Quote saved: ${currentQuoteNumber}`}
      />

      {/* Edit Cost Panel */}
      <EditCostPanel
        open={showEditCost}
        onClose={() => setShowEditCost(false)}
      />
    </Box>
  );
}
