/**
 * Nesting page - Stage 6
 * Run nesting optimization and view results
 * Based on IMPLEMENTATION_PLAN.md section 8.5
 */

import { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  Paper,
  Button,
  CircularProgress,
  Alert,
  TextField,
  List,
  ListItem,
  ListItemText,
  Divider,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  FormControlLabel,
  Switch,
  Chip,
  Tabs,
  Tab,
} from '@mui/material';
import { useNavigate } from 'react-router-dom';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useQuoteStore } from '../stores/quoteStore';
import { runNestingWorkflowWithBatching } from '../services/nestingService';
import { getNestingSettings, saveNestingSettings } from '../services/database';
import SvgViewer from '../components/Viewer/SvgViewer';
import BatchThumbnailCard from '../components/Nesting/BatchThumbnailCard';
import { useI18n } from '../i18n';
import SaveIcon from '@mui/icons-material/Save';
import {
  calculateMaterialCost,
  getSettings,
} from '../services/pricingServiceV2';
import {
  getAllMaterials,
  MaterialStock,
} from '../services/database';

export default function Nesting() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const files = useQuoteStore((state) => state.files);
  const nestingSvgUrl = useQuoteStore((state) => state.nestingSvgUrl);
  const nestingResult = useQuoteStore((state) => state.nestingResult);
  const setNestingResult = useQuoteStore((state) => state.setNestingResult);
  const materialCostsByType = useQuoteStore((state) => state.materialCostsByType);
  const setMaterialCostsByType = useQuoteStore((state) => state.setMaterialCostsByType);
  const batchedNestingResults = useQuoteStore((state) => state.batchedNestingResults);
  const setBatchedNestingResults = useQuoteStore((state) => state.setBatchedNestingResults);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stripHeight, setStripHeight] = useState<number>(6000);
  const [partSpacing, setPartSpacing] = useState<number>(5);
  const [timeLimit, setTimeLimit] = useState<number>(60);
  const [nestingMode, setNestingMode] = useState<'quick' | 'production'>('quick');
  const [enableMultiBin, setEnableMultiBin] = useState(false);
  const [sheetWidth, setSheetWidth] = useState<number>(2440);
  const [selectedBin, setSelectedBin] = useState<number>(0);
  const [applying, setApplying] = useState(false);
  const [applySuccess, setApplySuccess] = useState(false);
  const [materials, setMaterials] = useState<MaterialStock[]>([]);
  const [selectedBatchIndex, setSelectedBatchIndex] = useState<number>(0);

  // Load nesting settings from database on mount
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const settings = await getNestingSettings();
        setStripHeight(settings.stripHeight);
        setPartSpacing(settings.partSpacing);
        setTimeLimit(settings.timeLimit);
        console.log('Loaded nesting settings:', settings);
      } catch (err) {
        console.error('Failed to load nesting settings:', err);
      }
    };
    loadSettings();
  }, []);

  // Load materials from database for cost calculation
  useEffect(() => {
    getAllMaterials().then(setMaterials).catch(console.error);
  }, []);

  // Restore previous nesting result when component mounts
  useEffect(() => {
    if (nestingResult && nestingSvgUrl) {
      console.log('✅ Restored nesting result from Part Library cache');
      console.log(`   Utilization: ${(nestingResult.utilization * 100).toFixed(1)}%`);
      console.log(`   Items placed: ${nestingResult.itemsPlaced}`);
      console.log(`   Strip: ${nestingResult.stripWidth.toFixed(1)} x ${nestingResult.stripHeight.toFixed(1)}mm`);
    }
  }, [nestingResult, nestingSvgUrl]);

  // Save settings to database when they change (with debounce)
  useEffect(() => {
    const timer = setTimeout(() => {
      saveNestingSettings({ stripHeight, partSpacing, timeLimit })
        .then(() => console.log('Saved nesting settings'))
        .catch((err) => console.error('Failed to save nesting settings:', err));
    }, 1000);
    return () => clearTimeout(timer);
  }, [stripHeight, partSpacing, timeLimit]);

  // Filter only selected files for nesting
  const selectedFiles = files.filter((f) => f.selected !== false);

  const handleStartNesting = async () => {
    if (selectedFiles.length === 0) {
      setError(t.nesting.noFilesToNest);
      return;
    }

    setLoading(true);
    setError(null);
    setNestingResult(null, null);

    try {
      const batchedResult = await runNestingWorkflowWithBatching(
        selectedFiles,
        stripHeight,
        partSpacing,
        timeLimit,
        nestingMode,
        enableMultiBin ? sheetWidth : undefined
      );

      // Save all batches to store
      setBatchedNestingResults(batchedResult.batches);

      // Find first successful batch and display it
      const firstSuccess = batchedResult.batches.find(
        (b) => b.nestingResult.success && b.nestingResult.data
      );

      if (firstSuccess && firstSuccess.nestingResult.data) {
        setNestingResult(firstSuccess.nestingResult.data, firstSuccess.nestingResult.svgUrl || null);
        setSelectedBatchIndex(batchedResult.batches.indexOf(firstSuccess));
        setError(null);
      } else {
        setError(t.nesting.allBatchesFailed);
      }

      // Report partial failures
      const failed = batchedResult.batches.filter((b) => !b.nestingResult.success);
      if (failed.length > 0 && firstSuccess) {
        console.warn(`${failed.length} batch(es) failed:`, failed.map((b) => b.batchKey));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.nesting.nestingFailed);
    } finally {
      setLoading(false);
    }
  };

  const handleApplyToQuote = async () => {
    if (!batchedNestingResults || batchedNestingResults.length === 0) {
      if (!nestingResult) return;
    }

    setApplying(true);
    try {
      const settings = await getSettings();
      const materialMarkupMultiplier = 1 + (settings.default_material_markup || 0) / 100;
      const updatedMaterialCosts: typeof materialCostsByType = [];

      const batches = batchedNestingResults || [];

      for (const batch of batches) {
        if (!batch.nestingResult.success || !batch.nestingResult.data) continue;

        const data = batch.nestingResult.data;

        // Find material from DB using batch's material info
        const batchMaterial = materials.find(
          (m) =>
            m.name === batch.materialGroup &&
            m.grade === batch.materialGrade &&
            m.thickness === batch.materialThickness
        );
        if (!batchMaterial) {
          console.warn(`Material not found for batch: ${batch.batchKey}`);
          continue;
        }

        const stripArea = (data.stripWidth * data.stripHeight) / 1_000_000;
        const materialCost = calculateMaterialCost(
          data.stripWidth,
          data.stripHeight,
          batchMaterial,
          1
        );
        const totalCost = materialCost * materialMarkupMultiplier;

        updatedMaterialCosts.push({
          materialGroup: batch.materialGroup,
          grade: batch.materialGrade,
          thickness: batch.materialThickness,
          area: Math.round(stripArea * 100) / 100,
          costPerM2: Math.round((totalCost / stripArea) * 100) / 100,
          totalCost: Math.round(totalCost * 100) / 100,
          stripWidth: data.stripWidth,
          stripHeight: data.stripHeight,
        });
      }

      setMaterialCostsByType(updatedMaterialCosts);
      setApplySuccess(true);
      setTimeout(() => setApplySuccess(false), 5000);
    } catch (err: any) {
      console.error('Failed to apply nesting to quote:', err);
      setError(err.message || t.nesting.failedApplyNesting);
    } finally {
      setApplying(false);
    }
  };

  const handleNext = () => {
    navigate('/summary');
  };

  const handleBack = () => {
    navigate('/config');
  };

  const handleBatchSelect = (index: number) => {
    setSelectedBatchIndex(index);
    const batch = batchedNestingResults?.[index];
    if (batch?.nestingResult.success && batch.nestingResult.data) {
      setNestingResult(batch.nestingResult.data, batch.nestingResult.svgUrl || null);
    }
  };

  if (selectedFiles.length === 0) {
    return (
      <Box>
        <Typography variant="h4" gutterBottom>
          {t.nesting.title}
        </Typography>
        <Alert severity="info" sx={{ mt: 2 }}>
          {t.nesting.noFilesToNest}
        </Alert>
        <Box sx={{ mt: 2 }}>
          <Button variant="outlined" startIcon={<ArrowBackIcon />} onClick={() => navigate('/upload')}>
            {t.common.back}
          </Button>
        </Box>
      </Box>
    );
  }

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <Typography variant="h4" gutterBottom sx={{ flexShrink: 0 }}>
        {t.nesting.title}
      </Typography>

      <Box sx={{ display: 'flex', gap: { xs: 1.5, xl: 2 }, mt: 1, flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {/* Left: Controls and file list */}
        <Paper sx={{ width: { xs: 300, xl: 350 }, flexShrink: 0, p: { xs: 1.5, xl: 2 }, display: 'flex', flexDirection: 'column', gap: { xs: 1.25, xl: 2 }, minHeight: 0 }}>
          <Typography variant="h6">{t.nesting.nestingParameters}</Typography>

          <TextField
            label={t.nesting.sheetHeight}
            type="number"
            value={stripHeight}
            onChange={(e) => setStripHeight(Number(e.target.value))}
            fullWidth
            disabled={loading}
          />

          <TextField
            label={t.nesting.partSpacingMm}
            type="number"
            value={partSpacing}
            onChange={(e) => setPartSpacing(Number(e.target.value))}
            fullWidth
            disabled={loading}
          />

          <TextField
            label={t.nesting.timeLimitSecs}
            type="number"
            value={timeLimit}
            onChange={(e) => setTimeLimit(Number(e.target.value))}
            fullWidth
            disabled={loading}
            helperText={t.nesting.timeLimitHelper}
          />

          {/* Optimization Mode */}
          <FormControl fullWidth size="small">
            <InputLabel>{t.nesting.optimizationMode}</InputLabel>
            <Select
              value={nestingMode}
              label={t.nesting.optimizationMode}
              onChange={(e) => setNestingMode(e.target.value as 'quick' | 'production')}
              disabled={loading}
            >
              <MenuItem value="quick">{t.nesting.quick}</MenuItem>
              <MenuItem value="production">{t.nesting.production}</MenuItem>
            </Select>
          </FormControl>

          {/* Multi-Bin Toggle */}
          <Box sx={{ border: '1px solid #e0e0e0', borderRadius: 1, p: 1.5 }}>
            <FormControlLabel
              control={
                <Switch
                  checked={enableMultiBin}
                  onChange={(e) => setEnableMultiBin(e.target.checked)}
                  disabled={loading}
                />
              }
              label={t.nesting.enableMultiBin}
            />
            {enableMultiBin && (
              <TextField
                label={t.nesting.sheetWidth}
                type="number"
                value={sheetWidth}
                onChange={(e) => setSheetWidth(Number(e.target.value))}
                fullWidth
                size="small"
                disabled={loading}
                sx={{ mt: 1 }}
                helperText={t.nesting.sheetWidthHelper}
              />
            )}
          </Box>

          {nestingResult && nestingSvgUrl && (
            <Alert severity="success" sx={{ mb: 1 }}>
              ✅ {t.nesting.nestingResultLoaded.replace('{percent}', (nestingResult.utilization * 100).toFixed(1))}
            </Alert>
          )}

          <Button
            variant="contained"
            color="primary"
            fullWidth
            onClick={handleStartNesting}
            disabled={loading}
            startIcon={loading ? <CircularProgress size={20} /> : <PlayArrowIcon />}
          >
            {loading ? t.nesting.processing : (nestingResult ? t.nesting.recalculate : t.nesting.runNesting)}
          </Button>

          {error && (
            <Alert severity="error" onClose={() => setError(null)}>
              {error}
            </Alert>
          )}

          {/* Apply to Quote - only show when nesting result exists */}
          {nestingResult && nestingSvgUrl && (
            <>
              <Typography variant="subtitle2" color="text.secondary">
                {t.nesting.costImpact}
              </Typography>

              {/* Current material cost summary */}
              {materialCostsByType.length > 0 && (
                <Box sx={{ p: 1, bgcolor: 'grey.50', borderRadius: 1 }}>
                  {materialCostsByType.map((mc, idx) => (
                    <Typography key={idx} variant="body2">
                      {mc.materialGroup} {mc.thickness}mm: {mc.totalCost.toLocaleString()} ₫
                      <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                        ({mc.area} m², {(mc.stripWidth || 0).toFixed(0)}×{(mc.stripHeight || 0).toFixed(0)}mm)
                      </Typography>
                    </Typography>
                  ))}
                </Box>
              )}

              <Button
                variant="contained"
                color="success"
                fullWidth
                onClick={handleApplyToQuote}
                disabled={applying || !nestingResult}
                startIcon={applying ? <CircularProgress size={20} /> : <SaveIcon />}
              >
                {applying ? t.nesting.applying : t.nesting.applyToQuote}
              </Button>

              {applySuccess && (
                <Alert severity="success" onClose={() => setApplySuccess(false)}>
                  {t.nesting.appliedSuccess}
                </Alert>
              )}
            </>
          )}

          <Divider />

          <Typography variant="h6">{t.nesting.filesToNest} ({selectedFiles.length})</Typography>
          {batchedNestingResults && batchedNestingResults.length > 1 && (
            <Typography variant="caption" color="text.secondary">
              {batchedNestingResults.length} {t.nesting.batches}
            </Typography>
          )}
          <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
            <List dense>
              {selectedFiles.map((file) => (
                <ListItem key={file.id}>
                  <ListItemText
                    primary={file.name}
                    secondary={`${t.nesting.quantity}: ${file.quantity}`}
                  />
                </ListItem>
              ))}
            </List>
          </Box>
        </Paper>

        {/* Right: SVG Viewer + Multi-Bin Results */}
        <Paper sx={{ flex: 1, minWidth: 0, p: { xs: 1.5, xl: 2 }, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
            <Typography variant="h6">
              {t.nesting.title}
            </Typography>
            {batchedNestingResults && batchedNestingResults.length > 0 && (
              <Chip label={`${batchedNestingResults.length} ${t.nesting.batches}`} size="small" color="primary" variant="outlined" />
            )}
          </Box>

          {/* Batch Thumbnail Cards — Horizontal Scroll */}
          {batchedNestingResults && batchedNestingResults.length > 0 && (
            <Box
              sx={{
                display: 'flex',
                gap: 1.5,
                overflowX: 'auto',
                pb: 1,
                mb: 1,
                borderBottom: '1px solid #e0e0e0',
                minHeight: { xs: 150, xl: 200 },
                alignItems: 'flex-start',
                '&::-webkit-scrollbar': { height: 6 },
                '&::-webkit-scrollbar-thumb': { bgcolor: '#ccc', borderRadius: 3 },
              }}
            >
              {batchedNestingResults.map((batch, index) => (
                <BatchThumbnailCard
                  key={batch.batchKey}
                  batchKey={batch.batchKey}
                  materialGroup={batch.materialGroup}
                  materialGrade={batch.materialGrade}
                  materialThickness={batch.materialThickness}
                  filesCount={batch.files.length}
                  utilization={batch.nestingResult.data?.utilization ?? null}
                  itemsPlaced={batch.nestingResult.data?.itemsPlaced ?? null}
                  svgUrl={batch.nestingResult.svgUrl || null}
                  isSelected={selectedBatchIndex === index}
                  isSuccess={batch.nestingResult.success}
                  onClick={() => handleBatchSelect(index)}
                />
              ))}
            </Box>
          )}

          {/* Selected batch info chips */}
          {nestingResult && (
            <Box sx={{ display: 'flex', gap: 1, mb: 1, flexWrap: 'wrap' }}>
              <Chip label={`${t.nesting.utilization}: ${(nestingResult.utilization * 100).toFixed(1)}%`} color="primary" size="small" />
              <Chip label={`${t.nesting.placedItems}: ${nestingResult.itemsPlaced}`} size="small" variant="outlined" />
              <Chip label={`${nestingResult.stripWidth.toFixed(0)} × ${nestingResult.stripHeight.toFixed(0)} mm`} size="small" variant="outlined" />
              {batchedNestingResults && batchedNestingResults[selectedBatchIndex] && (
                <Chip
                  label={`${batchedNestingResults[selectedBatchIndex].materialGroup} ${batchedNestingResults[selectedBatchIndex].materialGrade} ${batchedNestingResults[selectedBatchIndex].materialThickness}mm`}
                  size="small"
                  color="secondary"
                />
              )}
            </Box>
          )}

          {/* Multi-Bin Tabs */}
          {nestingResult?.multiBinResult && nestingResult.multiBinResult.bins.length > 1 && (
            <Tabs
              value={selectedBin}
              onChange={(_, v) => setSelectedBin(v)}
              variant="scrollable"
              scrollButtons="auto"
              sx={{ mb: 1, borderBottom: 1, borderColor: 'divider' }}
            >
              <Tab label={t.nesting.fullStrip} value={0} />
              {nestingResult.multiBinResult.bins.map((bin, idx) => (
                <Tab
                  key={idx}
                  label={`${t.nesting.sheet} ${idx + 1} (${(bin.utilization * 100).toFixed(0)}%)`}
                  value={idx + 1}
                />
              ))}
            </Tabs>
          )}

          <Box sx={{ flexGrow: 1, minHeight: { xs: 220, xl: 300 }, position: 'relative' }}>
            <SvgViewer svgPath={nestingSvgUrl || ''} />
          </Box>

          {/* Multi-Bin Summary */}
          {nestingResult?.multiBinResult && (
            <Box sx={{ mt: 1, p: 1, bgcolor: 'grey.50', borderRadius: 1 }}>
              <Typography variant="body2" color="text.secondary">
                <strong>{t.nesting.multiBin}:</strong>{' '}
                {nestingResult.multiBinResult.totalSheets} {t.nesting.sheets},{' '}
                {t.nesting.overallUtilization}: {(nestingResult.multiBinResult.overallUtilization * 100).toFixed(1)}%
                {nestingResult.multiBinResult.unplacedItemIds.length > 0 && (
                  <Chip
                    label={`${nestingResult.multiBinResult.unplacedItemIds.length} ${t.nesting.unplaced}`}
                    color="warning"
                    size="small"
                    sx={{ ml: 1 }}
                  />
                )}
              </Typography>
            </Box>
          )}
        </Paper>
      </Box>

      {/* Navigation buttons */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: { xs: 1.5, xl: 3 }, flexShrink: 0 }}>
        <Button variant="outlined" startIcon={<ArrowBackIcon />} onClick={handleBack}>
          {t.common.back}
        </Button>
        {nestingSvgUrl && (
          <Button variant="contained" endIcon={<ArrowForwardIcon />} onClick={handleNext}>
            {t.common.next}
          </Button>
        )}
      </Box>
    </Box>
  );
}
