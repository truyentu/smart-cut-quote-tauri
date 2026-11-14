/**
 * Part Library Page
 * Source of truth for all part configurations
 * Replaces old PartConfig and Summary pages with a unified DataGrid interface
 */

import { useState, useCallback, useEffect } from 'react';
import {
  Box,
  Paper,
  Typography,
  Select,
  MenuItem,
  TextField,
  FormControl,
  InputLabel,
  SelectChangeEvent,
  Button,
  CircularProgress,
  Alert,
  Chip,
  Autocomplete,
  Checkbox,
  IconButton,
  Tooltip,
} from '@mui/material';
import { DataGrid, GridColDef, GridRenderCellParams } from '@mui/x-data-grid';
import CalculateIcon from '@mui/icons-material/Calculate';
import CheckBoxOutlineBlankIcon from '@mui/icons-material/CheckBoxOutlineBlank';
import CheckBoxIcon from '@mui/icons-material/CheckBox';
import EditIcon from '@mui/icons-material/Edit';
import MonetizationOnIcon from '@mui/icons-material/MonetizationOn';
import { useQuoteStore } from '../stores/quoteStore';
import { DxfFile } from '../types/quote';
import DxfThumbnail from '../components/Viewer/DxfThumbnail';
import PartThumbnail from '../components/Viewer/PartThumbnail';
import PreviewDialog from '../components/Dialogs/PreviewDialog';
import { DxfRepairDialog } from '../components/dxf-editor/DxfRepairDialog';
import { runNestingWorkflowWithBatching } from '../services/nestingService';
import {
  getAllMaterials,
  getAllMachines,
  getAllOperations,
  getNestingSettings,
  MaterialStock,
  Machine as DbMachine,
  Operation,
} from '../services/database';
import {
  calculateMaterialCost,
  calculateCuttingCost,
  calculatePiercingCost,
  calculateSmallHoleSurcharge,
  calculateOperationsCost,
  getSettings,
} from '../services/pricingServiceV2';
import { generateDxfThumbnail } from '../services/thumbnailService';
import { formatCurrency } from '../lib/formatCurrency';
import EditCostPanel from '../components/EditCost/EditCostPanel';
import { translateMaterialName, useI18n } from '../i18n';
import PartWeightChip from '../components/PartLibrary/PartWeightChip';
import CuttingTimeChip from '../components/PartLibrary/CuttingTimeChip';
import DuplicatePartAlert from '../components/PartLibrary/DuplicatePartAlert';
import { findDuplicatePartsBatch, type DuplicateMatch } from '../services/duplicateDetectionService';

const icon = <CheckBoxOutlineBlankIcon fontSize="small" />;
const checkedIcon = <CheckBoxIcon fontSize="small" />;

export default function PartLibrary() {
  const { t, language } = useI18n();
  const files = useQuoteStore((state) => state.files);
  const updateFile = useQuoteStore((state) => state.updateFile);
  const reparseMultiPartDxf = useQuoteStore((state) => state.reparseMultiPartDxf);
  const setNestingResult = useQuoteStore((state) => state.setNestingResult);
  const setBatchedNestingResults = useQuoteStore((state) => state.setBatchedNestingResults);
  const setMaterialCostsByType = useQuoteStore((state) => state.setMaterialCostsByType);
  const [previewFile, setPreviewFile] = useState<DxfFile | null>(null);
  const [editFilePath, setEditFilePath] = useState<string | null>(null);
  const [isCalculating, setIsCalculating] = useState(false);
  const [calculationError, setCalculationError] = useState<string | null>(null);
  const [calculationSuccess, setCalculationSuccess] = useState(false);
  const [showEditCost, setShowEditCost] = useState(false);

  // Database data
  const [materials, setMaterials] = useState<MaterialStock[]>([]);
  const [machines, setMachines] = useState<DbMachine[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [duplicateMap, setDuplicateMap] = useState<Map<string, DuplicateMatch[]>>(new Map());

  // Load database data on mount
  useEffect(() => {
    const loadData = async () => {
      try {
        setDataLoading(true);
        const [mats, machs, ops] = await Promise.all([
          getAllMaterials(),
          getAllMachines(),
          getAllOperations(),
        ]);
        setMaterials(mats);
        setMachines(machs);
        setOperations(ops);
      } catch (err) {
        console.error('Failed to load database data:', err);
        setCalculationError('Failed to load materials/machines from database');
      } finally {
        setDataLoading(false);
      }
    };

    loadData();
  }, []);

  // Duplicate detection on file list change
  useEffect(() => {
    if (files.length === 0) return;
    const names = files.map((f) => f.name);
    findDuplicatePartsBatch(names)
      .then(setDuplicateMap)
      .catch(() => {/* ignore */});
  }, [files.length]);

  // Helper functions for material hierarchy from database
  const getMaterialGroups = useCallback((): string[] => {
    const groups = new Set(materials.map((m) => m.name));
    return Array.from(groups).sort();
  }, [materials]);

  const getMaterialGrades = useCallback(
    (group: string): string[] => {
      const grades = new Set(
        materials.filter((m) => m.name === group).map((m) => m.grade)
      );
      return Array.from(grades).sort();
    },
    [materials]
  );

  const getMaterialThicknesses = useCallback(
    (group: string, grade: string): number[] => {
      return materials
        .filter((m) => m.name === group && m.grade === grade)
        .map((m) => m.thickness)
        .sort((a, b) => a - b);
    },
    [materials]
  );

  const getMaterialSpec = useCallback(
    (group: string, grade: string, thickness: number): MaterialStock | null => {
      return (
        materials.find(
          (m) => m.name === group && m.grade === grade && m.thickness === thickness
        ) || null
      );
    },
    [materials]
  );

  /**
   * Update file with new values (costs are calculated via nesting workflow)
   */
  const handleFileUpdate = useCallback(
    (fileId: string, updates: Partial<DxfFile>) => {
      updateFile(fileId, updates);
    },
    [updateFile]
  );

  /**
   * Run Nesting Workflow with Batching and Calculate Real Costs
   */
  const handleRunNestingAndCalculateCost = useCallback(async () => {
    setIsCalculating(true);
    setCalculationError(null);
    setCalculationSuccess(false);

    try {
      // Filter only selected files
      const selectedFiles = files.filter((f) => f.selected !== false);

      if (selectedFiles.length === 0) {
        setCalculationError(t.partLibrary.noFilesSelected);
        setIsCalculating(false);
        return;
      }

      console.log(`Starting nesting workflow with ${selectedFiles.length} selected files...`);

      // Step 1: Load nesting settings from database
      const nestingSettings = await getNestingSettings();
      console.log('Using nesting settings:', nestingSettings);

      // Step 2: Run nesting workflow with automatic batching using saved settings
      const batchedResult = await runNestingWorkflowWithBatching(
        selectedFiles,
        nestingSettings.stripHeight,
        nestingSettings.partSpacing,
        nestingSettings.timeLimit
      );

      if (!batchedResult.success) {
        throw new Error(batchedResult.error || 'Nesting workflow failed');
      }

      console.log(
        `Nesting completed: ${batchedResult.successfulBatches}/${batchedResult.totalBatches} batches successful`
      );

      // Step 3: Get settings for markup
      const settings = await getSettings();

      // Step 3: Calculate costs for each file using pricingServiceV2
      for (const batch of batchedResult.batches) {
        if (batch.nestingResult.success && batch.nestingResult.data) {
          for (const file of batch.files) {
            // Find material from database
            const material = materials.find(
              (m) =>
                m.id === file.material?.id ||
                (m.name === file.materialGroup &&
                  m.grade === file.materialGrade &&
                  m.thickness === file.materialThickness)
            );

            // Find machine from database
            const machine = machines.find((m) => m.id === file.machine || m.name === file.machine);

            if (material && batch.nestingResult.data) {
              // ✅ NEW APPROACH: Calculate FABRICATION cost only (NO material)

              // Calculate cutting cost
              const cutLength = file.metadata?.cutLength || 0;
              // Determine cut price per meter with fallback cascade:
              // 1. Machine hourly rate / cutting speed
              // 2. Material's cut_price_per_meter (from DB)
              // 3. Default hourly rate / cutting speed
              let cutPricePerMeter: number;
              if (machine && material.cutting_speed > 0) {
                cutPricePerMeter = (machine.hourly_rate / material.cutting_speed) / 60;
              } else if (material.cut_price_per_meter > 0) {
                cutPricePerMeter = material.cut_price_per_meter;
              } else if (material.cutting_speed > 0) {
                cutPricePerMeter = (settings.default_hourly_rate / material.cutting_speed) / 60;
              } else {
                cutPricePerMeter = 0;
              }
              const cuttingCost = calculateCuttingCost(
                cutLength,
                cutPricePerMeter,
                file.quantity
              );

              // Calculate piercing cost
              const pierceCount = file.metadata?.pierceCount || 1;
              const piercingCost = calculatePiercingCost(
                pierceCount,
                material.pierce_cost,
                file.quantity
              );

              // Calculate small hole surcharge
              const smallHoleResult = calculateSmallHoleSurcharge(
                file.metadata?.holeDetails,
                settings.small_hole_threshold,
                settings.free_small_holes,
                settings.small_hole_surcharge,
                file.quantity
              );
              const smallHoleSurcharge = smallHoleResult.surcharge;

              // Calculate operations cost
              const fileOperations = file.operations || [];
              const hourlyRate = machine?.hourly_rate || settings.default_hourly_rate;
              const operationsCost = calculateOperationsCost(fileOperations, operations, {
                quantity: file.quantity,
                area: file.metadata?.area,
                length: cutLength / 1000,
                count: pierceCount,
                hourlyRate: hourlyRate,
              });

              // Fabrication subtotal (NO material cost)
              const fabricationSubtotal = cuttingCost + piercingCost + operationsCost + smallHoleSurcharge;

              // Apply price markup to fabrication cost only
              const priceMarkupMultiplier = 1 + (file.priceMarkup || settings.default_price_markup) / 100;
              const totalFabricationCost = fabricationSubtotal * priceMarkupMultiplier;
              const unitFabricationCost = totalFabricationCost / file.quantity;

              // Generate thumbnail for PDF export
              const preview = await generateDxfThumbnail(file.path, 80);

              updateFile(file.id, {
                unitFabricationCost: Math.round(unitFabricationCost * 100) / 100,
                totalFabricationCost: Math.round(totalFabricationCost * 100) / 100,
                smallHoleCount: smallHoleResult.smallHoleCount,
                smallHoleChargedCount: smallHoleResult.chargedCount,
                smallHoleSurcharge: smallHoleResult.surcharge,
                preview: preview || undefined,
              });
            }
          }
        }
      }

      // ✅ CALCULATE MATERIAL COSTS GROUPED BY MATERIAL TYPE
      console.log('💰 Calculating material costs grouped by material type...');
      const materialCostsByType: any[] = [];

      for (const batch of batchedResult.batches) {
        if (!batch.nestingResult.success || !batch.nestingResult.data) continue;

        console.log(`Looking for material: name="${batch.materialGroup}", thickness=${batch.materialThickness}`);

        // Find material from database
        const batchMaterial = materials.find(
          (m) => m.name === batch.materialGroup && m.grade === batch.materialGrade && m.thickness === batch.materialThickness
        );

        if (!batchMaterial) {
          console.warn(`⚠️ Material not found for batch: ${batch.materialGroup} ${batch.materialGrade} ${batch.materialThickness}mm`);
          console.log('Available materials:', materials.map(m => ({ name: m.name, grade: m.grade, thickness: m.thickness })));
          continue;
        }

        if (batchMaterial) {
          // Calculate total area for this batch
          const stripArea = (batch.nestingResult.data.stripWidth * batch.nestingResult.data.stripHeight) / 1_000_000; // m²

          // Calculate material cost using existing function
          const materialCost = calculateMaterialCost(
            batch.nestingResult.data.stripWidth,
            batch.nestingResult.data.stripHeight,
            batchMaterial,
            1 // quantity = 1 (tính cho 1 strip)
          );

          // Apply material markup
          const materialMarkupMultiplier = 1 + (settings.default_material_markup || 0) / 100;
          const totalCost = materialCost * materialMarkupMultiplier;

          materialCostsByType.push({
            materialGroup: batch.materialGroup,
            grade: batchMaterial.grade,
            thickness: batch.materialThickness,
            area: Math.round(stripArea * 100) / 100, // Round to 2 decimals
            costPerM2: Math.round((totalCost / stripArea) * 100) / 100,
            totalCost: Math.round(totalCost * 100) / 100,
            stripWidth: batch.nestingResult.data.stripWidth,
            stripHeight: batch.nestingResult.data.stripHeight,
          });
        }
      }

      console.log('Material costs by type:', materialCostsByType);
      setMaterialCostsByType(materialCostsByType);

      // ✅ SAVE BATCHED NESTING RESULTS TO STORE
      console.log('💾 Saving batched nesting results to store...');
      setBatchedNestingResults(batchedResult.batches);

      // ✅ SELECT BEST BATCH TO DISPLAY IN NESTING PAGE
      // Find batch with highest utilization
      const bestBatch = batchedResult.batches.reduce((best, current) => {
        if (!current.nestingResult.data) return best;
        if (!best || !best.nestingResult.data) return current;
        return current.nestingResult.data.utilization > best.nestingResult.data.utilization
          ? current
          : best;
      }, batchedResult.batches[0]);

      // Save best batch result to main nesting store
      if (bestBatch && bestBatch.nestingResult.success && bestBatch.nestingResult.data) {
        console.log(
          `✅ Selected best batch: ${bestBatch.batchKey} (${(bestBatch.nestingResult.data.utilization * 100).toFixed(1)}% utilization)`
        );
        setNestingResult(bestBatch.nestingResult.data, bestBatch.nestingResult.svgUrl || null);
      }

      setCalculationSuccess(true);
      setTimeout(() => setCalculationSuccess(false), 5000);
    } catch (error: any) {
      console.error('Failed to run nesting and calculate cost:', error);
      setCalculationError(error.message || 'Failed to calculate costs');
    } finally {
      setIsCalculating(false);
    }
  }, [files, updateFile, materials, machines, operations, setNestingResult, setBatchedNestingResults, setMaterialCostsByType]);

  /**
   * Render Preview Cell (thumbnail + dimensions)
   * Supports both single-part DXF (DxfThumbnail) and multi-part DXF (PartThumbnail)
   */
  const renderPreviewCell = (params: GridRenderCellParams<DxfFile>) => {
    const file = params.row;
    const dimensions = file.metadata?.dimensions;

    // Check if this is a multi-part DXF with polygon data
    const isMultiPart = file.isFromMultiPart && file.partPolygon;

    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, alignItems: 'center', py: 1 }}>
        {/* Thumbnail - use PartThumbnail for multi-part, DxfThumbnail for single-part */}
        <Box
          onClick={(e) => {
            e.stopPropagation();
            setPreviewFile(file);
          }}
          sx={{
            width: 64,
            height: 64,
            border: '1px solid #eee',
            borderRadius: 1,
            overflow: 'hidden',
            flexShrink: 0,
            cursor: 'pointer',
            '&:hover': {
              borderColor: '#1976d2',
              boxShadow: 1,
            },
          }}
        >
          {isMultiPart && file.partPolygon ? (
            <PartThumbnail
              exterior={file.partPolygon.exterior}
              holes={file.partPolygon.holes}
              internalLines={file.partPolygon.internalLines}
              boundingBox={file.partPolygon.boundingBox}
              size={64}
            />
          ) : (
            <DxfThumbnail filePath={file.path} size={64} version={file.editVersion} />
          )}
        </Box>

        {/* Dimensions text only (below thumbnail) */}
        <Typography variant="caption" color="text.secondary">
          {dimensions
            ? `${dimensions.width.toFixed(2)} × ${dimensions.height.toFixed(2)}`
            : 'Calculating...'}
        </Typography>
      </Box>
    );
  };

  /**
   * Render Machine Select Cell
   */
  const renderMachineCell = (params: GridRenderCellParams<DxfFile>) => {
    const file = params.row;

    return (
      <FormControl fullWidth size="small">
        <Select
          value={file.machine || ''}
          onChange={(e: SelectChangeEvent) => {
            handleFileUpdate(file.id, { machine: e.target.value });
          }}
          displayEmpty
        >
          <MenuItem value="">
            <em>{t.partLibrary.selectMachine}</em>
          </MenuItem>
          {machines.map((machine) => (
            <MenuItem key={machine.id} value={machine.id}>
              {machine.name}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
    );
  };

  /**
   * Render Material 3-Level Select Cell
   */
  const renderMaterialCell = (params: GridRenderCellParams<DxfFile>) => {
    const file = params.row;
    const groups = getMaterialGroups();
    const grades = file.materialGroup ? getMaterialGrades(file.materialGroup) : [];
    const thicknesses =
      file.materialGroup && file.materialGrade
        ? getMaterialThicknesses(file.materialGroup, file.materialGrade)
        : [];

    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, width: '100%', py: 0.5, px: 0.5 }}>
        {/* Group Select */}
        <FormControl fullWidth size="small">
          <InputLabel>{t.partLibrary.group}</InputLabel>
          <Select
            value={file.materialGroup || ''}
            renderValue={(value) => value ? translateMaterialName(value, language) : <em>{t.partLibrary.selectGroup}</em>}
            onChange={(e: SelectChangeEvent) => {
              handleFileUpdate(file.id, {
                materialGroup: e.target.value,
                materialGrade: undefined,
                materialThickness: undefined,
              });
            }}
            label={t.partLibrary.group}
          >
            <MenuItem value="">
              <em>{t.partLibrary.selectGroup}</em>
            </MenuItem>
            {groups.map((group) => (
              <MenuItem key={group} value={group}>
                {translateMaterialName(group, language)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        {/* Grade Select */}
        <FormControl fullWidth size="small" disabled={!file.materialGroup}>
          <InputLabel>{t.partLibrary.grade}</InputLabel>
          <Select
            value={file.materialGrade || ''}
            onChange={(e: SelectChangeEvent) => {
              handleFileUpdate(file.id, {
                materialGrade: e.target.value,
                materialThickness: undefined,
              });
            }}
            label={t.partLibrary.grade}
          >
            <MenuItem value="">
              <em>{t.partLibrary.selectGrade}</em>
            </MenuItem>
            {grades.map((grade) => (
              <MenuItem key={grade} value={grade}>
                {grade}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        {/* Thickness Select */}
        <FormControl fullWidth size="small" disabled={!file.materialGrade}>
          <InputLabel>{t.partLibrary.thickness}</InputLabel>
          <Select
            value={file.materialThickness?.toString() || ''}
            onChange={(e: SelectChangeEvent) => {
              const thickness = Number(e.target.value);
              handleFileUpdate(file.id, { materialThickness: thickness });

              // Auto-populate material spec when all 3 levels selected
              if (file.materialGroup && file.materialGrade) {
                const spec = getMaterialSpec(file.materialGroup, file.materialGrade, thickness);
                if (spec) {
                  handleFileUpdate(file.id, {
                    materialThickness: thickness,
                    material: {
                      id: spec.id,
                      name: file.materialGroup,
                      grade: file.materialGrade,
                      thickness,
                      pricePerKg: spec.price_per_kg,
                      density: spec.density,
                      cuttingSpeed: spec.cutting_speed,
                      pierceCost: spec.pierce_cost,
                      cutPricePerMeter: 0, // Not used, calculated from cutting_speed
                    },
                  });
                }
              }
            }}
            label={t.partLibrary.thickness}
          >
            <MenuItem value="">
              <em>{t.partLibrary.selectThickness}</em>
            </MenuItem>
            {thicknesses.map((thickness) => (
              <MenuItem key={thickness} value={thickness.toString()}>
                {thickness} mm
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </Box>
    );
  };

  /**
   * Render Operations Cell with multi-select
   */
  const renderOperationsCell = (params: GridRenderCellParams<DxfFile>) => {
    const file = params.row;
    const selectedOps = file.operations || [];

    return (
      <Box sx={{ width: '100%', py: 0.5 }}>
        <Autocomplete
          multiple
          size="small"
          options={operations}
          getOptionLabel={(option) => option.name}
          value={operations.filter((op) => selectedOps.includes(op.name))}
          onChange={(_, newValue) => {
            handleFileUpdate(file.id, {
              operations: newValue.map((op) => op.name),
            });
          }}
          renderOption={(props, option, { selected }) => {
            const { key, ...restProps } = props;
            return (
              <li key={key} {...restProps}>
                <Checkbox
                  icon={icon}
                  checkedIcon={checkedIcon}
                  style={{ marginRight: 8 }}
                  checked={selected}
                />
                {option.name}
              </li>
            );
          }}
          renderTags={(value, getTagProps) =>
            value.map((option, index) => {
              const { key, ...restProps } = getTagProps({ index });
              return (
                <Chip
                  key={key}
                  label={option.name}
                  size="small"
                  {...restProps}
                />
              );
            })
          }
          renderInput={(params) => (
            <TextField
              {...params}
              placeholder={t.partLibrary.operations}
              variant="outlined"
              sx={{
                '& .MuiInputBase-root': {
                  minHeight: 38,
                  pr: '44px',
                },
                '& .MuiChip-root': {
                  maxWidth: 88,
                },
              }}
            />
          )}
          disableCloseOnSelect
        />
      </Box>
    );
  };

  /**
   * Column definitions for DataGrid
   */
  const columns: GridColDef<DxfFile>[] = [
    {
      field: 'name',
      headerName: t.partLibrary.name,
      width: 155,
      editable: false,
    },
    {
      field: 'preview',
      headerName: t.partLibrary.previewCol,
      width: 105,
      sortable: false,
      filterable: false,
      renderCell: renderPreviewCell,
    },
    {
      field: 'cutLength',
      headerName: t.partLibrary.cutLength + ' (mm)',
      width: 88,
      editable: false,
      renderCell: (params: GridRenderCellParams<DxfFile>) => {
        const cutLength = params.row.metadata?.cutLength;
        return (
          <Typography variant="body2">
            {cutLength != null ? Math.round(cutLength) : 'N/A'}
          </Typography>
        );
      },
    },
    {
      field: 'estimations',
      headerName: t.supplementary?.estimations || 'Est.',
      width: 96,
      sortable: false,
      filterable: false,
      renderCell: (params: GridRenderCellParams<DxfFile>) => {
        const file = params.row;
        const area = file.metadata?.area || 0;
        const thickness = file.materialThickness || 0;
        const material = file.material;
        const materialDb = materials.find(
          (m) => m.name === file.materialGroup && m.grade === file.materialGrade && m.thickness === thickness
        );
        const cutLength = file.metadata?.cutLength || 0;
        const pierceCount = file.metadata?.pierceCount || 0;
        const cuttingSpeed = materialDb?.cutting_speed || 0;
        const pierceTime = materialDb?.pierce_time || 0;
        const density = materialDb?.density || (material as any)?.density || 0;
        const dupes = duplicateMap.get(file.name);

        return (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, py: 0.5 }}>
            <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
              {density > 0 && thickness > 0 && area > 0 && (
                <PartWeightChip
                  areaMm2={area}
                  thicknessMm={thickness}
                  densityKgM3={density}
                  quantity={file.quantity}
                />
              )}
              {cuttingSpeed > 0 && cutLength > 0 && (
                <CuttingTimeChip
                  cuttingLengthMm={cutLength}
                  cuttingSpeedMMin={cuttingSpeed}
                  pierceCount={pierceCount}
                  pierceTimeSec={pierceTime}
                  quantity={file.quantity}
                />
              )}
            </Box>
            {dupes && dupes.length > 0 && (
              <DuplicatePartAlert matches={dupes} />
            )}
          </Box>
        );
      },
    },
    {
      field: 'quantity',
      headerName: t.partLibrary.quantity,
      width: 74,
      editable: true,
      type: 'number',
    },
    {
      field: 'machine',
      headerName: t.partLibrary.machine,
      width: 210,
      sortable: false,
      renderCell: renderMachineCell,
    },
    {
      field: 'material',
      headerName: t.partLibrary.material,
      width: 220,
      sortable: false,
      renderCell: renderMaterialCell,
    },
    {
      field: 'operations',
      headerName: t.partLibrary.operations,
      width: 135,
      sortable: false,
      renderCell: renderOperationsCell,
    },
    {
      field: 'smallHoleInfo',
      headerName: t.partLibrary.smallHoles,
      width: 72,
      sortable: false,
      renderCell: (params: GridRenderCellParams<DxfFile>) => {
        const file = params.row;
        const count = file.smallHoleCount || 0;
        const charged = file.smallHoleChargedCount || 0;
        if (count === 0) return <Typography variant="body2" color="text.secondary">—</Typography>;
        return (
          <Box>
            <Typography variant="body2">
              {count} {t.partLibrary.smallHoles.toLowerCase()}
            </Typography>
            {charged > 0 && (
              <Typography variant="caption" color="warning.main">
                +{charged} {t.partLibrary.chargedHoles}
              </Typography>
            )}
          </Box>
        );
      },
    },
    {
      field: 'unitFabricationCost',
      headerName: t.partLibrary.unitFabCost,
      width: 92,
      editable: false,
      renderCell: (params: GridRenderCellParams<DxfFile>) => {
        const value = params.row.unitFabricationCost;
        return (
          <Typography variant="body2">
            {value != null ? formatCurrency(value) : '0'}
          </Typography>
        );
      },
    },
    {
      field: 'totalFabricationCost',
      headerName: t.partLibrary.totalFabCost,
      width: 100,
      editable: false,
      renderCell: (params: GridRenderCellParams<DxfFile>) => {
        const value = params.row.totalFabricationCost;
        return (
          <Typography variant="body2">
            {value != null ? formatCurrency(value) : '0'}
          </Typography>
        );
      },
    },
    {
      field: 'actions',
      headerName: t.common.actions,
      width: 64,
      sortable: false,
      filterable: false,
      renderCell: (params: GridRenderCellParams<DxfFile>) => {
        const file = params.row;
        return (
          <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
            <Tooltip title={t.partLibrary.editDxf}>
              <IconButton
                color="primary"
                size="small"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditFilePath(file.path);
                }}
              >
                <EditIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Box>
        );
      },
    },
  ];

  // Show loading state while fetching database data
  if (dataLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
        <CircularProgress />
        <Typography sx={{ ml: 2 }}>{t.common.loading}</Typography>
      </Box>
    );
  }

  // Validate files array before rendering DataGrid
  const validFiles = Array.isArray(files) ? files.filter((f) => f && typeof f === 'object' && f.id) : [];
  const columnVisibilityModel = {
    machine: false,
  };

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', gap: { xs: 1, xl: 2 } }}>
      {/* Header */}
      <Paper sx={{ p: { xs: 1.5, xl: 2 }, flexShrink: 0 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
          <Typography variant="h5">
            {t.partLibrary.title}
          </Typography>
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button
              variant="outlined"
              color="info"
              startIcon={<MonetizationOnIcon />}
              onClick={() => setShowEditCost(true)}
              disabled={validFiles.every(f => !f.totalFabricationCost)}
            >
              {t.partLibrary.editCost}
            </Button>
            <Button
            variant="contained"
            color="primary"
            size="large"
            startIcon={isCalculating ? <CircularProgress size={20} color="inherit" /> : <CalculateIcon />}
            onClick={handleRunNestingAndCalculateCost}
            disabled={isCalculating || validFiles.length === 0}
          >
            {isCalculating ? t.upload.processingStatus : t.partLibrary.runNesting}
          </Button>
          </Box>
        </Box>
        <Typography variant="body2" color="text.secondary" gutterBottom>
          {t.partLibrary.configureHint}
        </Typography>

        {/* Success Message */}
        {calculationSuccess && (
          <Alert severity="success" sx={{ mt: 1 }}>
            ✓ {t.partLibrary.nestingSuccess}
          </Alert>
        )}

        {/* Error Message */}
        {calculationError && (
          <Alert severity="error" sx={{ mt: 1 }} onClose={() => setCalculationError(null)}>
            {t.common.error}: {calculationError}
          </Alert>
        )}
      </Paper>

      {/* DataGrid */}
      <Paper sx={{ flexGrow: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {validFiles.length === 0 ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexGrow: 1, gap: 2 }}>
            <Typography color="text.secondary" variant="h6">
              {t.partLibrary.noFiles}
            </Typography>
          </Box>
        ) : (
          <DataGrid
            rows={validFiles}
            columns={columns}
            columnVisibilityModel={columnVisibilityModel}
            checkboxSelection
            disableRowSelectionOnClick
            rowSelectionModel={{
              type: 'include',
              ids: new Set(validFiles.filter(f => f.selected !== false).map(f => f.id)),
            }}
            onRowSelectionModelChange={(newSelection) => {
              const selectedIds = newSelection.ids;
              validFiles.forEach(f => {
                const shouldBeSelected = selectedIds.has(f.id);
                if ((f.selected !== false) !== shouldBeSelected) {
                  updateFile(f.id, { selected: shouldBeSelected });
                }
              });
            }}
            rowHeight={148}
            processRowUpdate={(newRow) => {
              handleFileUpdate(newRow.id, newRow);
              return newRow;
            }}
            onProcessRowUpdateError={(error) => {
              console.error('Row update error:', error);
            }}
            initialState={{
              pagination: {
                paginationModel: { pageSize: 25 },
              },
            }}
            pageSizeOptions={[10, 25, 50, 100]}
            sx={{
              '& .MuiDataGrid-cell': {
                padding: 0.75,
              },
            }}
          />
        )}
      </Paper>

      {/* Summary */}
      <Paper sx={{ p: { xs: 1.25, xl: 2 }, flexShrink: 0 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
          <Typography variant="body1">
            <strong>{t.partLibrary.totalParts}:</strong> {validFiles.length}
          </Typography>
          <Typography variant="body1">
            <strong>{t.partLibrary.totalQuantity}:</strong> {validFiles.reduce((sum, f) => sum + (f.quantity || 0), 0)}
          </Typography>
          <Typography variant="h6" color="primary">
            <strong>{t.partLibrary.totalFabrication}:</strong> {formatCurrency(validFiles.reduce((sum, f) => sum + (f.totalFabricationCost || 0), 0))}
          </Typography>
        </Box>
      </Paper>

      {/* Preview Dialog */}
      <PreviewDialog
        file={previewFile}
        open={!!previewFile}
        onClose={() => setPreviewFile(null)}
      />

      {/* DXF Repair Editor Dialog */}
      <DxfRepairDialog
        open={!!editFilePath}
        filePath={editFilePath}
        onClose={() => setEditFilePath(null)}
        onSave={() => {
          // Legacy callback
          setEditFilePath(null);
        }}
        onSaveComplete={(savedFilePath, partIndex) => {
          // Refresh file data after save
          console.log('PartLibrary: onSaveComplete', { savedFilePath, partIndex });

          if (partIndex !== undefined) {
            // Multi-part DXF - re-parse all parts
            reparseMultiPartDxf(savedFilePath);
          } else {
            // Single file - increment editVersion to force thumbnail refresh
            const file = files.find((f) => f.path === savedFilePath);
            if (file) {
              updateFile(file.id, { editVersion: (file.editVersion || 0) + 1 });
            }
          }
          setEditFilePath(null);
        }}
      />

      {/* Edit Cost Panel */}
      <EditCostPanel
        open={showEditCost}
        onClose={() => setShowEditCost(false)}
      />
    </Box>
  );
}
