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
import { runNestingWorkflow } from '../services/nestingService';
import { getNestingSettings, saveNestingSettings } from '../services/database';
import SvgViewer from '../components/Viewer/SvgViewer';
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

  const handleStartNesting = async () => {
    if (files.length === 0) {
      setError(t.nesting.noFilesToNest);
      return;
    }

    setLoading(true);
    setError(null);
    // Clear old result when starting new nesting
    setNestingResult(null, null);

    try {
      const result = await runNestingWorkflow(
        files,
        stripHeight,
        partSpacing,
        timeLimit,
        nestingMode,
        enableMultiBin ? sheetWidth : undefined
      );

      if (result.success && result.data && result.svgUrl) {
        // Save result to store (both result and svgUrl)
        setNestingResult(result.data, result.svgUrl);
        setError(null);
      } else {
        setError(result.error || 'Nesting failed with unknown error');
      }
    } catch (err: any) {
      setError(err.message || 'An unexpected error occurred');
    } finally {
      setLoading(false);
    }
  };

  const handleApplyToQuote = async () => {
    if (!nestingResult) return;

    setApplying(true);
    try {
      const settings = await getSettings();
      const materialMarkupMultiplier = 1 + (settings.default_material_markup || 0) / 100;
      const updatedMaterialCosts: typeof materialCostsByType = [];

      // Group files by material+thickness (same logic as Library batching)
      const materialGroups = new Map<string, { materialGroup: string; thickness: number; files: typeof files }>();
      for (const file of files) {
        const matGroup = file.materialGroup || file.material?.name || 'Unknown';
        const matThickness = file.materialThickness || file.material?.thickness || 0;
        const key = `${matGroup}-${matThickness}mm`;
        if (!materialGroups.has(key)) {
          materialGroups.set(key, { materialGroup: matGroup, thickness: matThickness, files: [] });
        }
        materialGroups.get(key)!.files.push(file);
      }

      // For each material group, calculate cost using current nestingResult dimensions
      for (const [, group] of materialGroups) {
        const batchMaterial = materials.find(
          (m) => m.name === group.materialGroup && m.thickness === group.thickness
        );
        if (!batchMaterial) continue;

        const stripArea = (nestingResult.stripWidth * nestingResult.stripHeight) / 1_000_000;
        const materialCost = calculateMaterialCost(
          nestingResult.stripWidth,
          nestingResult.stripHeight,
          batchMaterial,
          1
        );
        const totalCost = materialCost * materialMarkupMultiplier;

        updatedMaterialCosts.push({
          materialGroup: group.materialGroup,
          grade: batchMaterial.grade,
          thickness: group.thickness,
          area: Math.round(stripArea * 100) / 100,
          costPerM2: Math.round((totalCost / stripArea) * 100) / 100,
          totalCost: Math.round(totalCost * 100) / 100,
          stripWidth: nestingResult.stripWidth,
          stripHeight: nestingResult.stripHeight,
        });
      }

      setMaterialCostsByType(updatedMaterialCosts);
      setApplySuccess(true);
      setTimeout(() => setApplySuccess(false), 5000);
    } catch (err: any) {
      console.error('Failed to apply nesting to quote:', err);
      setError(err.message || 'Failed to apply nesting result');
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

  if (files.length === 0) {
    return (
      <Box>
        <Typography variant="h4" gutterBottom>
          {t.nesting.title}
        </Typography>
        <Alert severity="info" sx={{ mt: 2 }}>
          {t.nesting.noFiles}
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
    <Box>
      <Typography variant="h4" gutterBottom>
        {t.nesting.title}
      </Typography>

      <Box sx={{ display: 'flex', gap: 2, mt: 2, height: 'calc(100vh - 300px)' }}>
        {/* Left: Controls and file list */}
        <Paper sx={{ width: 350, p: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Typography variant="h6">Nesting Parameters</Typography>

          <TextField
            label={t.nesting.sheetHeight}
            type="number"
            value={stripHeight}
            onChange={(e) => setStripHeight(Number(e.target.value))}
            fullWidth
            disabled={loading}
          />

          <TextField
            label="Part Spacing (mm)"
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
            helperText="Lower = faster, higher = better optimization"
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
                helperText="Max width per sheet"
              />
            )}
          </Box>

          {nestingResult && nestingSvgUrl && (
            <Alert severity="success" sx={{ mb: 1 }}>
              ✅ Nesting result loaded from Part Library ({(nestingResult.utilization * 100).toFixed(1)}% utilization).
              You can use it or recalculate with different parameters.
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
            {loading ? 'Processing...' : (nestingResult ? 'Recalculate' : t.nesting.runNesting)}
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
                {applying ? 'Applying...' : t.nesting.applyToQuote}
              </Button>

              {applySuccess && (
                <Alert severity="success" onClose={() => setApplySuccess(false)}>
                  {t.nesting.appliedSuccess}
                </Alert>
              )}
            </>
          )}

          <Divider />

          <Typography variant="h6">Files to Nest ({files.length})</Typography>
          <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
            <List dense>
              {files.map((file) => (
                <ListItem key={file.id}>
                  <ListItemText
                    primary={file.name}
                    secondary={`Quantity: ${file.quantity}`}
                  />
                </ListItem>
              ))}
            </List>
          </Box>
        </Paper>

        {/* Right: SVG Viewer + Multi-Bin Results */}
        <Paper sx={{ flex: 1, p: 2, overflow: 'auto', display: 'flex', flexDirection: 'column' }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
            <Typography variant="h6">
              Nesting Result
            </Typography>
            {nestingResult && (
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Chip
                  label={`${(nestingResult.utilization * 100).toFixed(1)}% ${t.nesting.utilization}`}
                  color="primary"
                  size="small"
                />
                <Chip
                  label={`${nestingResult.itemsPlaced} ${t.nesting.placedItems}`}
                  size="small"
                />
                {nestingResult.multiBinResult && (
                  <Chip
                    label={`${nestingResult.multiBinResult.totalSheets} ${t.nesting.sheets}`}
                    color="secondary"
                    size="small"
                  />
                )}
              </Box>
            )}
          </Box>

          {/* Multi-Bin Tabs */}
          {nestingResult?.multiBinResult && nestingResult.multiBinResult.bins.length > 1 && (
            <Tabs
              value={selectedBin}
              onChange={(_, v) => setSelectedBin(v)}
              variant="scrollable"
              scrollButtons="auto"
              sx={{ mb: 1, borderBottom: 1, borderColor: 'divider' }}
            >
              <Tab label="Full Strip" value={0} />
              {nestingResult.multiBinResult.bins.map((bin, idx) => (
                <Tab
                  key={idx}
                  label={`Sheet ${idx + 1} (${(bin.utilization * 100).toFixed(0)}%)`}
                  value={idx + 1}
                />
              ))}
            </Tabs>
          )}

          <Box sx={{ flexGrow: 1 }}>
            <SvgViewer svgPath={nestingSvgUrl || ''} />
          </Box>

          {/* Multi-Bin Summary */}
          {nestingResult?.multiBinResult && (
            <Box sx={{ mt: 1, p: 1, bgcolor: 'grey.50', borderRadius: 1 }}>
              <Typography variant="body2" color="text.secondary">
                <strong>Multi-Bin:</strong>{' '}
                {nestingResult.multiBinResult.totalSheets} {t.nesting.sheets},{' '}
                {t.nesting.overallUtilization}: {(nestingResult.multiBinResult.overallUtilization * 100).toFixed(1)}%
                {nestingResult.multiBinResult.unplacedItemIds.length > 0 && (
                  <Chip
                    label={`${nestingResult.multiBinResult.unplacedItemIds.length} unplaced`}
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
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 3 }}>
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
